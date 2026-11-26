import { Router } from 'express';
import mongoose from 'mongoose';
import Opportunity from '../models/Opportunity.js';
import { runNow, getStatus } from '../scheduler/cron.js';
import { ensureAuth } from '../middleware/auth.js';
import { logger } from '../utils/logger.js';
import { scrapeUrl } from '../scrapers/customUrl.js';
import { normalize } from '../pipeline/normalizer.js';
import { deduplicate } from '../pipeline/deduplicator.js';
import { tagOpportunities } from '../pipeline/aiTagger.js';

const router = Router();

const SORTABLE_FIELDS = ['createdAt', 'deadline', 'title', 'scrapedAt', 'updatedAt'];

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Split a comma-separated query value into a clean string array. */
const listParam = (v) => String(v).split(',').map((s) => s.trim()).filter(Boolean);

const toPositiveInt = (v, fallback, max) => {
  const n = parseInt(v, 10);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return max ? Math.min(n, max) : n;
};

/** Build a filter object from query params */
function buildFilter(query) {
  const filter = {};
  if (query.source) filter.source = { $in: listParam(query.source) };
  if (query.type) filter.type = { $in: listParam(query.type) };
  if (query.sector) filter.sector = { $in: listParam(query.sector) };
  if (query.stage) filter.stage = { $in: listParam(query.stage) };
  if (query.mode) filter.mode = String(query.mode);
  if (query.active !== undefined) filter.isActive = query.active === 'true';
  if (query.ids) {
    filter._id = { $in: listParam(query.ids).filter((id) => mongoose.isValidObjectId(id)) };
  }
  // Substring search (the $text index only matches whole words, so "hack" never found "hackathon")
  if (query.search && String(query.search).trim()) {
    const rx = new RegExp(escapeRegex(String(query.search).trim()), 'i');
    filter.$or = [{ title: rx }, { description: rx }, { organizer: rx }, { tags: rx }, { sector: rx }];
  }

  // Deadline filter
  if (query.deadline) {
    const now = new Date();
    if (query.deadline === 'week') {
      filter.deadline = { $gte: now, $lte: new Date(now.getTime() + 7 * 864e5) };
    } else if (query.deadline === 'month') {
      filter.deadline = { $gte: now, $lte: new Date(now.getTime() + 30 * 864e5) };
    } else if (query.deadline === 'expired') {
      filter.deadline = { $lt: now };
    }
  }

  return filter;
}

/**
 * GET /api/opportunities — List with pagination, filtering, search
 */
router.get('/', ensureAuth, async (req, res) => {
  try {
    const page = toPositiveInt(req.query.page, 1);
    const limit = toPositiveInt(req.query.limit, 20, 100);
    const sortBy = SORTABLE_FIELDS.includes(req.query.sortBy) ? req.query.sortBy : 'createdAt';
    const order = req.query.order === 'asc' ? 1 : -1;
    const filter = buildFilter(req.query);
    const skip = (page - 1) * limit;
    const sort = { [sortBy]: order, _id: order };

    const [opportunities, total] = await Promise.all([
      Opportunity.find(filter).sort(sort).skip(skip).limit(limit).lean(),
      Opportunity.countDocuments(filter),
    ]);

    res.json({
      opportunities,
      pagination: {
        page,
        limit,
        total,
        pages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (err) {
    logger.error(`[API] GET /opportunities: ${err.message}`);
    res.status(500).json({ error: 'Failed to fetch opportunities' });
  }
});

/**
 * GET /api/opportunities/stats — Aggregate statistics
 */
router.get('/stats', ensureAuth, async (req, res) => {
  try {
    const now = new Date();
    const [total, active, bySource, byType, closingSoon] = await Promise.all([
      Opportunity.countDocuments(),
      Opportunity.countDocuments({ isActive: true }),
      Opportunity.aggregate([{ $group: { _id: '$source', count: { $sum: 1 } } }]),
      Opportunity.aggregate([{ $group: { _id: '$type', count: { $sum: 1 } } }]),
      Opportunity.countDocuments({
        deadline: { $gte: now, $lte: new Date(now.getTime() + 7 * 864e5) },
      }),
    ]);

    res.json({
      total,
      active,
      closingSoon,
      bySource: Object.fromEntries(bySource.map((s) => [s._id, s.count])),
      byType: Object.fromEntries(byType.map((t) => [t._id, t.count])),
    });
  } catch (err) {
    logger.error(`[API] GET /stats: ${err.message}`);
    res.status(500).json({ error: 'Failed to fetch stats' });
  }
});

/**
 * GET /api/opportunities/export/csv — Download all opportunities as CSV
 */
router.get('/export/csv', ensureAuth, async (req, res) => {
  try {
    const filter = buildFilter(req.query);
    const opps = await Opportunity.find(filter)
      .sort({ createdAt: -1 })
      .lean();

    const headers = [
      'Title', 'Type', 'Source', 'Organizer', 'Location', 'Mode',
      'Deadline', 'Funding', 'Prize', 'Sectors', 'Stages', 'Tags',
      'Description', 'Source URL',
    ];

    const escape = (val) => {
      const str = String(val || '').replace(/"/g, '""');
      return str.includes(',') || str.includes('"') || str.includes('\n')
        ? `"${str}"`
        : str;
    };

    const rows = opps.map((o) =>
      [
        o.title, o.type, o.source, o.organizer, o.location, o.mode,
        o.deadline ? new Date(o.deadline).toLocaleDateString('en-IN') : '',
        o.fundingAmount, o.prize,
        (o.sector || []).join('; '), (o.stage || []).join('; '), (o.tags || []).join('; '),
        (o.description || '').substring(0, 200), o.sourceUrl,
      ].map(escape).join(',')
    );

    const BOM = '\uFEFF';
    const csv = BOM + [headers.join(','), ...rows].join('\n');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="opportunities_${Date.now()}.csv"`);
    res.setHeader('Cache-Control', 'no-cache');
    res.send(csv);
  } catch (err) {
    logger.error(`[API] CSV export: ${err.message}`);
    res.status(500).json({ error: 'Export failed' });
  }
});

/**
 * GET /api/opportunities/scrape/status — Is a scrape pipeline currently running?
 */
router.get('/scrape/status', ensureAuth, (req, res) => {
  res.json(getStatus());
});

/**
 * GET /api/opportunities/:id
 */
router.get('/:id', ensureAuth, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Not found' });
    const opp = await Opportunity.findById(req.params.id).lean();
    if (!opp) return res.status(404).json({ error: 'Not found' });
    res.json(opp);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch opportunity' });
  }
});

/**
 * POST /api/opportunities/scrape — Trigger manual scrape
 */
router.post('/scrape', ensureAuth, async (req, res) => {
  try {
    if (getStatus().running) {
      return res.status(409).json({ message: 'A scrape is already running', status: 'running' });
    }
    logger.info('[API] Manual scrape triggered');
    runNow().catch((err) => logger.error(`[API] Scrape failed: ${err.message}`));
    res.json({ message: 'Scrape pipeline started', status: 'running' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to start scrape' });
  }
});

/**
 * POST /api/opportunities/scrape-url — Scrape a custom URL and save results to DB
 */
router.post('/scrape-url', ensureAuth, async (req, res) => {
  try {
    const { url } = req.body;
    if (!url || typeof url !== 'string') {
      return res.status(400).json({ error: 'URL is required' });
    }

    // Validate URL format — only plain web pages
    let parsedUrl;
    try { parsedUrl = new URL(url.trim()); } catch {
      return res.status(400).json({ error: 'Invalid URL format' });
    }
    if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
      return res.status(400).json({ error: 'Only http and https URLs are supported' });
    }

    logger.info(`[API] Custom scrape requested: ${parsedUrl.href}`);
    const rawItems = await scrapeUrl(parsedUrl.href);

    if (rawItems.length === 0) {
      return res.json({ message: 'No opportunities found on this page', items: [], saved: 0 });
    }

    // Normalize → drop items already in the DB → tag (same pipeline as the scheduled scrape)
    const normalized = normalize(rawItems);
    const unique = await deduplicate(normalized);
    const tagged = unique.length ? await tagOpportunities(unique) : [];

    let saved = 0;
    if (tagged.length) {
      try {
        const result = await Opportunity.insertMany(tagged, { ordered: false });
        saved = result.length;
      } catch (err) {
        if (!Array.isArray(err.insertedDocs)) throw err;
        saved = err.insertedDocs.length;
      }
    }

    const skipped = normalized.length - saved;
    logger.info(`[API] Custom scrape: ${rawItems.length} found, ${saved} saved`);
    res.json({
      message: `Found ${rawItems.length} opportunities, saved ${saved} new` +
        (skipped > 0 ? ` (${skipped} already existed or were invalid)` : ''),
      items: tagged,
      saved,
    });
  } catch (err) {
    logger.error(`[API] Custom scrape failed: ${err.message}`);
    res.status(500).json({ error: err.message || 'Scrape failed' });
  }
});

/**
 * DELETE /api/opportunities/:id
 */
router.delete('/:id', ensureAuth, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Not found' });
    const result = await Opportunity.findByIdAndDelete(req.params.id);
    if (!result) return res.status(404).json({ error: 'Not found' });
    res.json({ message: 'Deleted' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete' });
  }
});

export default router;
