/**
 * 02_Repository.gs
 * Repository / Data-Access Layer (DAL) over Google Sheets.
 * Designed so the persistence backend can be swapped (e.g., to Firestore or Cloud SQL)
 * without rewriting business logic modules.
 */

var Repo = {
  _ss: null,
  _sheets: {},
  _memoryCache: {},

  getSpreadsheet: function () {
    if (Repo._ss) return Repo._ss;
    var props = PropertiesService.getScriptProperties();
    var ssId = props.getProperty('VGT_SPREADSHEET_ID');
    if (ssId) {
      Repo._ss = SpreadsheetApp.openById(ssId);
      return Repo._ss;
    }
    var active = SpreadsheetApp.getActiveSpreadsheet();
    if (active) {
      props.setProperty('VGT_SPREADSHEET_ID', active.getId());
      Repo._ss = active;
      return Repo._ss;
    }
    var created = SpreadsheetApp.create('Vertex_Global_Tech_DB');
    props.setProperty('VGT_SPREADSHEET_ID', created.getId());
    Repo._ss = created;
    return Repo._ss;
  },

  _getSheet: function (tableName) {
    var cols = Config.SCHEMA[tableName];
    if (!cols) {
      throw new Error('UNKNOWN_TABLE: ' + tableName);
    }
    if (Repo._sheets[tableName]) return Repo._sheets[tableName];
    var ss = Repo.getSpreadsheet();
    var sheet = ss.getSheetByName(tableName);
    if (!sheet) {
      sheet = ss.insertSheet(tableName);
      sheet.getRange(1, 1, 1, cols.length).setValues([cols]);
      sheet.setFrozenRows(1);
    }
    Repo._sheets[tableName] = sheet;
    return sheet;
  },

  ensureSchema: function () {
    return Utils.withLock(function () {
      var ss = Repo.getSpreadsheet();
      var existing = {};
      var sheets = ss.getSheets();
      for (var i = 0; i < sheets.length; i++) {
        existing[sheets[i].getName()] = sheets[i];
      }
      var tableNames = Object.keys(Config.SCHEMA);
      for (var t = 0; t < tableNames.length; t++) {
        var name = tableNames[t];
        var cols = Config.SCHEMA[name];
        if (!existing[name]) {
          var s = ss.insertSheet(name);
          s.getRange(1, 1, 1, cols.length).setValues([cols]);
          s.setFrozenRows(1);
        } else {
          var sh = existing[name];
          var lastCol = sh.getLastColumn();
          if (lastCol === 0) {
            sh.getRange(1, 1, 1, cols.length).setValues([cols]);
            sh.setFrozenRows(1);
          } else {
            var currentHeaders = sh.getRange(1, 1, 1, lastCol).getValues()[0];
            var missing = [];
            for (var c = 0; c < cols.length; c++) {
              if (currentHeaders.indexOf(cols[c]) === -1) {
                missing.push(cols[c]);
              }
            }
            if (missing.length > 0) {
              sh.getRange(1, lastCol + 1, 1, missing.length).setValues([missing]);
            }
          }
        }
      }
      Repo.clearCache();
      return { tables: tableNames.length };
    });
  },

  clearCache: function (tableName) {
    if (tableName) {
      delete Repo._memoryCache[tableName];
      try {
        CacheService.getScriptCache().remove('VGT_TBL_' + tableName);
      } catch (e) {}
    } else {
      Repo._memoryCache = {};
    }
  },

  _readTableRaw: function (tableName) {
    if (Repo._memoryCache[tableName]) {
      return Repo._memoryCache[tableName];
    }
    try {
      var cached = CacheService.getScriptCache().get('VGT_TBL_' + tableName);
      if (cached) {
        var parsed = JSON.parse(cached);
        Repo._memoryCache[tableName] = parsed;
        return parsed;
      }
    } catch (e) {}

    var sheet = Repo._getSheet(tableName);
    var lastRow = sheet.getLastRow();
    var lastCol = sheet.getLastColumn();
    if (lastRow <= 1 || lastCol === 0) {
      Repo._memoryCache[tableName] = [];
      return [];
    }

    var values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
    var headers = values[0];
    var rows = [];
    for (var r = 1; r < values.length; r++) {
      var rowArr = values[r];
      var obj = {};
      var hasData = false;
      for (var c = 0; c < headers.length; c++) {
        var key = headers[c];
        if (!key) continue;
        var cell = rowArr[c];
        if (cell instanceof Date) {
          cell = cell.toISOString();
        } else if (typeof cell === 'boolean') {
          cell = cell ? 'true' : 'false';
        }
        if (cell !== '' && cell !== null && cell !== undefined) {
          hasData = true;
        }
        obj[key] = cell;
      }
      if (hasData && obj.id) {
        rows.push(obj);
      }
    }

    Repo._memoryCache[tableName] = rows;
    try {
      var json = JSON.stringify(rows);
      if (json.length < 95000) {
        CacheService.getScriptCache().put('VGT_TBL_' + tableName, json, 120);
      }
    } catch (e) {}
    return rows;
  },

  findAll: function (tableName, predicateOrFilter, opts) {
    var rows = Repo._readTableRaw(tableName);
    var filtered = [];
    if (!predicateOrFilter) {
      filtered = rows.slice();
    } else if (typeof predicateOrFilter === 'function') {
      for (var i = 0; i < rows.length; i++) {
        if (predicateOrFilter(rows[i])) filtered.push(rows[i]);
      }
    } else {
      var keys = Object.keys(predicateOrFilter);
      for (var j = 0; j < rows.length; j++) {
        var match = true;
        for (var k = 0; k < keys.length; k++) {
          var key = keys[k];
          var rv = rows[j][key];
          var fv = predicateOrFilter[key];
          if (typeof rv === 'boolean') rv = rv ? 'true' : 'false';
          if (typeof fv === 'boolean') fv = fv ? 'true' : 'false';
          if (String(rv === undefined || rv === null ? '' : rv) !== String(fv === undefined || fv === null ? '' : fv)) {
            match = false;
            break;
          }
        }
        if (match) filtered.push(rows[j]);
      }
    }

    if (opts && opts.sortBy) {
      var field = opts.sortBy;
      var dir = opts.sortDir === 'asc' ? 1 : -1;
      filtered.sort(function (a, b) {
        var va = a[field] || '';
        var vb = b[field] || '';
        if (va < vb) return -1 * dir;
        if (va > vb) return 1 * dir;
        return 0;
      });
    }

    if (opts && opts.page) {
      return Utils.paginate(filtered, opts.page, opts.pageSize || 25);
    }
    return filtered;
  },

  findById: function (tableName, id) {
    if (!id) return null;
    var rows = Repo._readTableRaw(tableName);
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].id === id) return Object.assign({}, rows[i]);
    }
    return null;
  },

  findOne: function (tableName, predicateOrFilter) {
    var res = Repo.findAll(tableName, predicateOrFilter);
    return res.length > 0 ? Object.assign({}, res[0]) : null;
  },

  insert: function (tableName, record, actorId) {
    return Utils.withLock(function () {
      var cols = Config.SCHEMA[tableName];
      var sheet = Repo._getSheet(tableName);
      var now = Utils.nowIso();
      var item = Object.assign({}, record);
      if (!item.id) {
        item.id = Utils.generateId(tableName.substring(0, 3).toUpperCase());
      }
      if (!item.createdAt) item.createdAt = now;
      item.updatedAt = now;
      if (!item.createdBy) item.createdBy = actorId || 'SYSTEM';

      var rowValues = [];
      for (var c = 0; c < cols.length; c++) {
        var val = item[cols[c]];
        if (typeof val === 'string' && /^\+[0-9\s\-()]+$/.test(val)) val = "'" + val;
        if (typeof val === 'string' && val.length > 49000) val = val.substring(0, 49000);
        rowValues.push(val === undefined || val === null ? '' : val);
      }
      sheet.appendRow(rowValues);
      Repo.clearCache(tableName);
      return item;
    });
  },

  update: function (tableName, id, patch, actorId) {
    return Utils.withLock(function () {
      var cols = Config.SCHEMA[tableName];
      var sheet = Repo._getSheet(tableName);
      var lastRow = sheet.getLastRow();
      if (lastRow <= 1) return null;

      var lastCol = sheet.getLastColumn();
      var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
      var idColIdx = headers.indexOf('id');
      if (idColIdx === -1) throw new Error('MISSING_ID_COLUMN: ' + tableName);

      var idValues = sheet.getRange(2, idColIdx + 1, lastRow - 1, 1).getValues();
      var targetRow = -1;
      for (var r = 0; r < idValues.length; r++) {
        if (idValues[r][0] === id) {
          targetRow = r + 2;
          break;
        }
      }
      if (targetRow === -1) return null;

      var currentRow = sheet.getRange(targetRow, 1, 1, lastCol).getValues()[0];
      var obj = {};
      for (var c = 0; c < headers.length; c++) {
        var val = currentRow[c];
        if (val instanceof Date) val = val.toISOString();
        obj[headers[c]] = val;
      }

      var patchKeys = Object.keys(patch || {});
      for (var p = 0; p < patchKeys.length; p++) {
        var k = patchKeys[p];
        if (k !== 'id' && k !== 'createdAt') {
          obj[k] = patch[k];
        }
      }
      obj.updatedAt = Utils.nowIso();

      var updatedArr = [];
      for (var h = 0; h < headers.length; h++) {
        var v = obj[headers[h]];
        if (typeof v === 'string' && /^\+[0-9\s\-()]+$/.test(v)) v = "'" + v;
        if (typeof v === 'string' && v.length > 49000) v = v.substring(0, 49000);
        updatedArr.push(v === undefined || v === null ? '' : v);
      }
      sheet.getRange(targetRow, 1, 1, headers.length).setValues([updatedArr]);
      Repo.clearCache(tableName);
      return obj;
    });
  },

  remove: function (tableName, id) {
    return Utils.withLock(function () {
      var sheet = Repo._getSheet(tableName);
      var lastRow = sheet.getLastRow();
      if (lastRow <= 1) return false;
      var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
      var idColIdx = headers.indexOf('id');
      var idValues = sheet.getRange(2, idColIdx + 1, lastRow - 1, 1).getValues();
      for (var r = 0; r < idValues.length; r++) {
        if (idValues[r][0] === id) {
          sheet.deleteRow(r + 2);
          Repo.clearCache(tableName);
          return true;
        }
      }
      return false;
    });
  },

  nextSequence: function (seqKey) {
    return Utils.withLock(function () {
      var props = PropertiesService.getScriptProperties();
      var propKey = 'VGT_SEQ_' + seqKey;
      var current = Utils.toNumber(props.getProperty(propKey), 0);
      var next = current + 1;
      props.setProperty(propKey, String(next));
      return next;
    });
  },

  checkIdempotency: function (key, action) {
    if (!key) return null;
    var existing = Repo.findOne('IdempotencyKeys', { key: key, action: action });
    if (!existing) return null;
    if (existing.expiresAt && existing.expiresAt < Utils.nowIso()) {
      return null;
    }
    return Utils.parseJsonSafe(existing.responseJson, null);
  },

  saveIdempotency: function (key, action, responseObj) {
    if (!key) return;
    Repo.insert('IdempotencyKeys', {
      key: key,
      action: action,
      responseJson: JSON.stringify(responseObj),
      expiresAt: Utils.addHoursIso(24)
    }, 'SYSTEM');
  },

  _seeded: false,
  seedInitialData: function (force) {
    if (!force && Repo._seeded) return { seeded: true, cached: true };
    if (!force) {
      try {
        if (PropertiesService.getScriptProperties().getProperty('VGT_SEEDED_V2') === '1') {
          Repo._seeded = true;
          return { seeded: true, cached: true };
        }
      } catch (e) {}
    }
    Repo.ensureSchema();

    // 1. Seed Roles & Permissions
    var existingRoles = Repo.findAll('Roles');
    if (existingRoles.length === 0) {
      var roleNames = Object.keys(Config.ROLE_PERMISSIONS);
      for (var r = 0; r < roleNames.length; r++) {
        var rName = roleNames[r];
        Repo.insert('Roles', {
          name: rName,
          description: rName + ' system role',
          isSystem: 'true',
          status: 'Active'
        }, 'SYSTEM');

        var perms = Config.ROLE_PERMISSIONS[rName];
        for (var p = 0; p < Config.ALL_PERMISSIONS.length; p++) {
          var pKey = Config.ALL_PERMISSIONS[p];
          var allowed = perms.indexOf('*') !== -1 || perms.indexOf(pKey) !== -1;
          Repo.insert('Permissions', {
            roleName: rName,
            permissionKey: pKey,
            allowed: allowed ? 'true' : 'false'
          }, 'SYSTEM');
        }
      }
    }

    // 2. Seed Core Services & Plans
    var officialPricing = {
      'hire-telecaller': {
        deliveryTimeline: 'Coming Soon (Email Updates When Active)',
        addons: [
          { name: 'Bilingual Script & Calling SOP Setup (Upcoming)', price: 0 }
        ],
        plans: [
          { tier: 'Coming Soon', name: 'Dedicated Telecaller — Monthly Package (Coming Soon)', price: 0, monthly: 0, days: 30, features: ['Status: UPCOMING / UNDER PREPARATION', 'Dedicated trained telecaller for outbound & follow-up calls', 'Daily call logs & lead status updates inside your portal', 'Submit an inquiry to get notified by email when launched'] }
        ]
      },
      'lead-data-packs': {
        deliveryTimeline: '24 - 48 Hours / Monthly & Yearly Packs',
        addons: [
          { name: 'Extra 1,000 Targeted Contacts Pack', price: 999 },
          { name: 'City / Category Custom Filtering', price: 499 },
          { name: 'WhatsApp Outreach Template Pack', price: 799 }
        ],
        plans: [
          { tier: 'Starter Monthly', name: 'Starter Data Pack — 1,000 Leads/Month (₹1,999/mo)', price: 1999, monthly: 1999, days: 30, features: ['1,000 Targeted Business / Customer Leads per month', 'Excel / Google Sheets ready format', 'Suitable for Telecalling & WhatsApp outreach', 'City & industry-wise selection'] },
          { tier: 'Growth Monthly', name: 'Growth Data Pack — 3,000 Leads/Month (₹4,999/mo)', price: 4999, monthly: 4999, days: 30, features: ['3,000 Targeted Leads per month', 'Cleaned & organized Excel / Google Sheets format', 'Multi-city & niche filtering included', 'Priority delivery & support'] },
          { tier: 'Pro Monthly', name: 'Pro Data Pack — 10,000 Leads/Month (₹9,999/mo)', price: 9999, monthly: 9999, days: 30, features: ['10,000 Targeted Leads per month', 'Dedicated sales/telecalling sheet setup', 'Priority filtering by state, city & category', 'Monthly refresh support'] },
          { tier: 'Annual Pack', name: 'Annual Business Data Pack — Yearly (₹24,999/yr)', price: 24999, monthly: 0, days: 365, features: ['Monthly refreshed lead data batches for 12 months', 'Industry, city & state-wise targeting', 'Best value for regular telecalling & sales teams', 'Editable by Admin anytime'] }
        ]
      },
      'erp-development': {
        deliveryTimeline: 'Custom Timeline (Based on Requirements)',
        addons: [
          { name: 'Data Migration & Legacy Import (Custom Quote)', price: 0 },
          { name: 'Staff Training & Dedicated AMC Support (Custom Quote)', price: 0 }
        ],
        plans: [
          { tier: 'Custom Code ERP', name: 'Custom Code ERP — Request Quotation (Price Based on Requirements)', price: 0, monthly: 0, days: 0, features: ['Tailored ERP built from scratch for your exact workflow', 'Modules: Sales, CRM, Inventory, Accounts, HR & Payroll', 'Admin reviews your requirements & sends a custom quotation', 'No fixed price — 100% requirement-based quote'] },
          { tier: 'Odoo ERP', name: 'Odoo ERP Implementation — Request Quotation (Price Based on Requirements)', price: 0, monthly: 0, days: 0, features: ['Odoo ERP setup, customization & custom module development', 'Data migration, automation & team training', 'Admin reviews your requirements & sends a custom quotation', 'No fixed price — 100% requirement-based quote'] }
        ]
      },
      'graphic-video-editing': {
        deliveryTimeline: '24 - 72 Hours / Monthly Retainer',
        addons: [
          { name: 'Logo Design (3 Concepts)', price: 2999 },
          { name: 'Express 24-Hour Delivery', price: 499 },
          { name: 'Editable Source Files (PSD / AI / PR)', price: 999 },
          { name: 'Voiceover & Subtitles Pack', price: 799 }
        ],
        plans: [
          { tier: 'Single Graphic', name: 'Single Graphic Post / Banner (₹499)', price: 499, monthly: 0, days: 2, features: ['1 Custom Branded Graphic Design', '1 Revision Round', 'HD Export (Social / WhatsApp / Print Ready)'] },
          { tier: 'Monthly Graphics', name: 'Monthly Graphics Pack — 12 Posts (₹4,999/mo)', price: 4999, monthly: 4999, days: 30, features: ['12 Branded Social Media Posts', 'Festival Creatives Included', 'Consistent Brand Colors & Typography', 'Priority Revisions'] },
          { tier: 'Single Video', name: 'Single Reel / Short Video Edit (₹999)', price: 999, monthly: 0, days: 3, features: ['Up to 60 Seconds Professional Edit', 'Smooth Transitions, Captions & Music', 'Basic Color Grading & HD Export'] },
          { tier: 'Monthly Videos', name: 'Monthly Reels & Video Pack — 12 Videos (₹9,999/mo)', price: 9999, monthly: 9999, days: 30, features: ['12 High-Quality Reels / Shorts Edits', 'Engaging Hooks, Subtitles & Trending Audio', 'Fast Turnaround & Priority Support'] },
          { tier: 'Full Creative Combo', name: 'Graphics + Video Combo (₹13,999/mo)', price: 13999, monthly: 13999, days: 30, features: ['12 Custom Graphic Posts + 8 Edited Reels', 'FREE Festival Posts Bonus', 'Brand Consistency Across Platforms', 'Priority Delivery & Support'] }
        ]
      },
      'seo-aeo-geo': {
        deliveryTimeline: 'Annual (12 Months — 100% Advance)',
        addons: [
          { name: 'Additional Location Landing Pages (per batch)', price: 4999 },
          { name: 'Custom Blog / Content Pack (Monthly)', price: 5999 }
        ],
        plans: [
          { tier: 'Domestic', name: 'India-Based SEO, AEO & GEO Package (₹30,000 / Year)', price: 30000, monthly: 0, days: 365, features: ['Client-Selected Target States, Cities, Districts & Areas (West/North/South/East/Central India)', 'India, State, City & District Keyword Research', 'Location-Based Competitor Analysis', 'Technical, On-Page & Off-Page SEO Optimization', 'Local SEO Strategy & Google Business Profile Optimization', 'Location-Based Landing Page Recommendations', 'Quality Backlink Building & Directory Submissions', 'Content & Meta Tag Optimization', 'Google Search Console, Analytics & Ranking Monitoring', 'Monthly SEO Performance Reports (12 Months)'] },
          { tier: 'International', name: 'International SEO, AEO & GEO Package (₹40,000 / Year)', price: 40000, monthly: 0, days: 365, features: ['Target Countries: USA, UK, Canada, Australia, UAE, Saudi Arabia, Germany, France, Singapore & more', 'Target Country-Based Keyword Research & Competitor Analysis', 'International Technical SEO & Country-Based On-Page SEO', 'International Keyword Optimization & Content Optimization', 'Country-Relevant Backlink Building & International Business Listings', 'International URL & Hreflang Optimization (where applicable)', 'Google Search Console, Organic Traffic & Keyword Ranking Monitoring', 'Monthly SEO Performance Reports (12 Months — 100% Advance)'] }
        ]
      },
      'whatsapp-api-integration': {
        deliveryTimeline: 'Monthly (Meta Messaging Charges Usage-Based)',
        addons: [
          { name: 'Custom CRM / Google Sheets Webhook Sync', price: 3999 },
          { name: 'Additional Chatbot Flow Setup', price: 2499 }
        ],
        plans: [
          { tier: 'Starter', name: 'Starter — WhatsApp API & Automation (₹3,999/mo)', price: 3999, monthly: 3999, days: 30, features: ['WhatsApp Business API setup', 'Basic automation & auto-replies', 'Customer inquiry management', 'Marketing campaign setup', 'Up to 1,000 marketing messages*', 'Monthly optimization & support'] },
          { tier: 'Growth', name: 'Growth — Most Popular (₹6,999/mo)', price: 6999, monthly: 6999, days: 30, features: ['Everything in Starter', 'Advanced automation / chatbot', 'Lead capture & follow-up', 'WhatsApp marketing campaigns', 'Up to 2,500 marketing messages*', 'Campaign strategy & optimization', 'Priority support'] },
          { tier: 'Premium', name: 'Premium — Full Automation & Badge Guidance (₹9,999/mo)', price: 9999, monthly: 9999, days: 30, features: ['Everything in Growth', 'Advanced customer journey automation', 'Multiple automated flows & lead nurturing', 'Up to 5,000 marketing messages*', 'Campaign management & optimization', 'Official WhatsApp Green/Blue Badge application guidance*'] }
        ]
      },
      'meta-ads': {
        deliveryTimeline: 'Monthly (Campaign Setup & Optimization)',
        addons: [
          { name: 'Ad Creative Design Pack (5 Statics + 2 Reels)', price: 2999 },
          { name: 'Pixel & Conversion API (CAPI) Setup', price: 3999 }
        ],
        plans: [
          { tier: 'Management Only', name: 'Meta Ads Management Fee Only (₹2,000/mo — Ad Budget Separate)', price: 2000, monthly: 2000, days: 30, features: ['Facebook & Instagram Ad Campaign Setup', 'Audience Targeting & Optimization', 'Performance Monitoring & Weekly Check-ins', 'Note: Advertising budget paid separately by client (not included)'] },
          { tier: 'All-Inclusive', name: 'Meta Ads All-Inclusive (₹25,000/mo — With Ad Budget)', price: 25000, monthly: 25000, days: 30, features: ['Management Fee + Meta Ad Budget Included', 'Facebook & Instagram Lead / Boosting Campaigns', 'Creative Optimization, Targeting & Reporting', 'Dedicated Priority Support'] }
        ]
      },
      'google-ads': {
        deliveryTimeline: '15 Days / Monthly (GST + Management)',
        addons: [
          { name: 'Custom Landing Page Setup (Lead Conversion)', price: 8000 },
          { name: 'Dedicated Call Tracking & CRM Sync', price: 5000 }
        ],
        plans: [
          { tier: 'Management Only', name: 'Google Ads Management Fee Only (₹8,000/mo — Ad Budget Separate)', price: 8000, monthly: 8000, days: 30, features: ['Google Ads Setup, Search & Call Campaigns', 'Keyword Research & Weekly Optimization', 'Monthly Performance Report', 'Note: Advertising budget paid separately by client (not included)'] },
          { tier: 'All-Inclusive', name: 'Google Ads All-Inclusive (₹30,000/mo — With Ad Budget)', price: 30000, monthly: 30000, days: 30, features: ['Management Fee + Google Ad Budget Included', 'Search, Call & WhatsApp Lead Campaigns', 'Conversion Tracking & Weekly Optimization', 'Dedicated Priority Support'] },
          { tier: 'Starter', name: 'Starter Plan (Monthly — GST + Ad Spend Included)', price: 17000, monthly: 17000, days: 30, features: ['Google Ads Setup & 1 Search Campaign', 'WhatsApp & Call Leads', 'Keyword Research & Ahmedabad Local Targeting', 'Weekly Optimization & Monthly Report', 'Expected Leads: 10–30/Month (Approx)', 'Basic Support'] },
          { tier: 'Growth', name: 'Growth Plan (Monthly — GST + Ad Spend Included)', price: 25000, monthly: 25000, days: 30, features: ['Everything in Starter Plan', 'Advanced Keyword Research & Better Audience Targeting', 'WhatsApp Lead Campaign & Call Ads', 'Ad Optimization & Competitor Analysis', 'Expected Leads: 30–70/Month (Approx)', 'Priority Support'] },
          { tier: 'Professional Scaling', name: 'Professional Scaling Plan (Monthly — GST + Ad Spend Included)', price: 45000, monthly: 45000, days: 30, features: ['Everything in Growth Plan', 'Multiple Campaign Management & Advanced Optimization', 'Conversion Tracking, Remarketing Ads & A/B Testing', 'High Intent Keyword Targeting & Audience Scaling', 'Weekly Strategy Updates', 'Expected Leads: 60–150+/Month (Approx)', 'Premium Priority Support'] },
          { tier: 'Starter Half-Month', name: 'Starter Half-Month Trial (15 Days)', price: 10000, monthly: 0, days: 15, features: ['15 Days Campaign Management', 'Ad Setup & Optimization', 'WhatsApp & Call Leads', 'Expected Leads: 8–20 (Approx)', 'Performance Monitoring & Reporting'] },
          { tier: 'Growth Half-Month', name: 'Growth Half-Month Trial (15 Days)', price: 15000, monthly: 0, days: 15, features: ['15 Days Campaign Management', 'Ad Setup & Optimization', 'WhatsApp & Call Leads', 'Expected Leads: 20–45 (Approx)', 'Performance Monitoring & Reporting'] },
          { tier: 'Professional Half-Month', name: 'Professional Scaling Half-Month Trial (15 Days)', price: 25000, monthly: 0, days: 15, features: ['15 Days Campaign Management', 'Ad Setup & Optimization', 'WhatsApp & Call Leads', 'Expected Leads: 40–90+ (Approx)', 'Performance Monitoring & Reporting'] }
        ]
      },
      'social-media-management': {
        deliveryTimeline: 'Monthly (Pay 1 Month, Get 2nd Month FREE)',
        addons: [
          { name: 'Basic Automation Setup (Instagram & Messenger)', price: 1000 },
          { name: 'Advanced Automation Setup (Smart Flows & Lead Capture)', price: 3000 }
        ],
        plans: [
          { tier: 'IG + FB Growth', name: 'Instagram & Facebook Management (₹8,000/mo — GST + Ad Spend Included)', price: 8000, monthly: 8000, days: 30, features: ['Boosting included for any 3 contents on Instagram & Facebook', 'Content Options: 3 Posts + 2 Videos OR 6 Posts OR 4 Videos', 'Professional Designing, Video Editing, Captions & Hashtags', 'Content Posting Included', 'BONUS: FREE Festival Posts (extra)', 'Offer: Pay 1st Month & Get 2nd Month FREE (once)'] },
          { tier: 'Multi-Platform Growth', name: 'IG, FB, LinkedIn, Threads & YouTube (₹10,000/mo — GST + Ad Spend Included)', price: 10000, monthly: 10000, days: 30, features: ['Boosting included for any 3 contents on Instagram, Facebook & YouTube', 'Multi-Platform Management (IG, FB, LinkedIn, Threads, YouTube)', 'Content Options: 3 Posts + 2 Videos OR 6 Posts OR 4 Videos', 'Professional Designing, Video Editing, Captions & Hashtags', 'Content Posting Included', 'BONUS: FREE Festival Posts (extra)', 'Offer: Pay 1st Month & Get 2nd Month FREE (once)'] },
          { tier: 'Daily Posting Plan', name: 'Daily Posting & Full Management (₹16,000 – ₹20,000/mo)', price: 16000, monthly: 16000, days: 30, features: ['Daily Scheduled Posting (Mon–Sun Content Calendar)', 'Creative Posts + High-Quality Reels & Video Editing', 'Captions, Hashtags, Boosting & Engagement Strategy', 'Multi-Platform Scheduling & Approval Workflow', 'BONUS: FREE Festival Posts (extra)', 'Monthly Performance & Analytics Report'] }
        ]
      },
      'application-development': {
        deliveryTimeline: '4 - 12 Weeks',
        addons: [
          { name: 'Chat & Messaging System (₹15,000 – ₹25,000)', price: 15000 },
          { name: 'Payment Gateway Integration (₹10,000 – ₹20,000)', price: 10000 },
          { name: 'Admin Dashboard (Web) (₹25,000 – ₹45,000)', price: 25000 },
          { name: 'Push Notification Panel (₹8,000 – ₹15,000)', price: 8000 },
          { name: 'AI-based Recommendations (₹20,000 – ₹40,000)', price: 20000 },
          { name: 'Maintenance & Updates (Monthly) (₹8,000 – ₹20,000)', price: 8000 }
        ],
        plans: [
          { tier: 'Basic', name: 'Basic (₹70,000 – ₹90,000)', price: 70000, monthly: 0, days: 30, features: ['Single Platform, Up to 5 Screens', 'Push Notifications', 'Cost-effective quick deployment', 'Modern mobile presence'] },
          { tier: 'Standard', name: 'Standard (₹1,00,000 – ₹1,40,000)', price: 100000, monthly: 0, days: 45, features: ['Cross-platform, 10 Screens', 'API Integration & Analytics', 'Greater reach & user insights', 'Seamless performance'] },
          { tier: 'Professional', name: 'Professional (₹1,60,000 – ₹2,20,000)', price: 160000, monthly: 0, days: 75, features: ['Multi-platform, Real-time Sync', 'Security & App Store Launch', 'Enterprise-grade apps & robust backend', 'Scalable performance'] }
        ]
      },
      'ui-ux-development': {
        deliveryTimeline: '1 - 4 Weeks',
        addons: [
          { name: 'Dark Mode UI (App)', price: 5000 },
          { name: 'Animations & Micro-Interactions', price: 10000 },
          { name: 'Custom Icon Pack (App)', price: 6000 },
          { name: 'UX Audit & Testing (App)', price: 12000 },
          { name: 'Interactive Prototype (Figma)', price: 6000 },
          { name: 'Accessibility Optimization (WCAG)', price: 8000 },
          { name: 'AI-Based Recommendations UI', price: 15000 },
          { name: 'Design System Setup (Developers)', price: 15000 },
          { name: 'Scroll / Hover Animations (GSAP / Lottie)', price: 10000 },
          { name: 'Landing Page UI', price: 8000 },
          { name: 'Custom Illustration Set', price: 6000 },
          { name: 'UX Audit + SEO Alignment (Web)', price: 12000 },
          { name: 'Brand Style Guide', price: 8000 },
          { name: 'Responsive Prototype (Desktop + Mobile)', price: 6000 }
        ],
        plans: [
          { tier: 'App Basic', name: 'App UI/UX Basic (₹25,000 – ₹40,000)', price: 25000, monthly: 0, days: 10, features: ['Up to 5 Screens', 'Wireframes & Color System', 'Basic Prototype', 'Startups / MVPs quick design setup'] },
          { tier: 'App Standard', name: 'App UI/UX Standard (₹45,000 – ₹70,000)', price: 45000, monthly: 0, days: 18, features: ['6–12 Screens', 'UX Research & User Flow', 'Interactive Prototype', 'Small to mid-level apps needing polish'] },
          { tier: 'App Professional', name: 'App UI/UX Professional (₹80,000 – ₹1,20,000)', price: 80000, monthly: 0, days: 28, features: ['Unlimited Screens', 'Design System & UX Audit', 'Micro-interactions & Developer Handoff', 'Enterprise apps & full product design'] },
          { tier: 'Web Basic', name: 'Website UI/UX Basic (₹20,000 – ₹35,000)', price: 20000, monthly: 0, days: 10, features: ['Up to 5 Pages', 'Wireframes & Layout Design', 'Color & Font Setup'] },
          { tier: 'Web Standard', name: 'Website UI/UX Standard (₹40,000 – ₹60,000)', price: 40000, monthly: 0, days: 18, features: ['6–12 Pages', 'Responsive Design & User Flow', 'Interactive Prototype'] },
          { tier: 'Web Professional', name: 'Website UI/UX Professional (₹70,000 – ₹1,00,000)', price: 70000, monthly: 0, days: 28, features: ['Unlimited Pages', 'Advanced Animations & UI System', 'Full UX Research & Developer Handoff'] }
        ]
      },
      'marketplace-listing-management': {
        deliveryTimeline: '3 - 10 Days',
        addons: [
          { name: 'Additional 10 Product Listings', price: 1499 },
          { name: 'A+ Content / Brand Store Setup', price: 3999 },
          { name: 'Priority Account Health Support', price: 2999 }
        ],
        plans: [
          { tier: 'Amazon IN', name: 'Amazon Seller Central India (.in)', price: 5999, monthly: 0, days: 5, features: ['Brand setup included', 'Unlimited product listings', 'Basic SEO & Category setup'] },
          { tier: 'Amazon US', name: 'Amazon Seller Central US (.com)', price: 7499, monthly: 0, days: 7, features: ['Brand setup included', 'Unlimited listings', 'Advanced SEO'] },
          { tier: 'Amazon Combo', name: 'Amazon Combo (.in + .com)', price: 8999, monthly: 0, days: 7, features: ['Both marketplace setup', 'Brand included', 'Unlimited listings both'] },
          { tier: 'Meesho', name: 'Meesho Supplier Panel', price: 2999, monthly: 0, days: 4, features: ['Brand setup', 'Unlimited products'] },
          { tier: 'Udaan', name: 'Udaan', price: 3999, monthly: 0, days: 4, features: ['Brand setup', 'Bulk upload'] },
          { tier: 'TradeIndia', name: 'TradeIndia', price: 4799, monthly: 0, days: 5, features: ['Brand setup', '10 products'] },
          { tier: 'IndiaMART', name: 'IndiaMART', price: 4999, monthly: 0, days: 5, features: ['Brand profile', '8–10 products', 'Inquiry setup'] },
          { tier: 'ExportersIndia', name: 'ExportersIndia', price: 4499, monthly: 0, days: 5, features: ['Brand setup', '8–10 products'] },
          { tier: 'eBay', name: 'eBay Seller Hub', price: 5999, monthly: 0, days: 5, features: ['Brand setup', '10–15 listings'] },
          { tier: 'Alibaba', name: 'Alibaba.com', price: 7999, monthly: 0, days: 7, features: ['Brand setup', '10–15 products'] },
          { tier: 'Etsy', name: 'Etsy', price: 5499, monthly: 0, days: 5, features: ['Shop setup + Brand setup', '10–15 product listings', 'SEO tags + keywords'] },
          { tier: 'IndustryBuying', name: 'IndustryBuying', price: 4999, monthly: 0, days: 5, features: ['Brand setup', '10 products'] },
          { tier: 'Starter Package', name: 'Starter Package', price: 6999, monthly: 0, days: 7, features: ['Amazon (.in) + Meesho'] },
          { tier: 'Business Package', name: 'Business Package', price: 10999, monthly: 0, days: 10, features: ['Amazon (.in + .com) + Meesho + IndiaMART'] },
          { tier: 'Advance Package', name: 'Advance Package', price: 12999, monthly: 0, days: 10, features: ['4–5 platforms'] },
          { tier: 'Complete Business', name: 'Complete Business Package', price: 15999, monthly: 0, days: 14, features: ['6 platforms'] },
          { tier: 'Global Package', name: 'Global Package', price: 19999, monthly: 0, days: 14, features: ['All platforms (including Etsy + Alibaba)'] },
          { tier: 'Hourly Handling', name: 'Marketplace Handling & Ads — Hourly (₹499/hr)', price: 499, monthly: 0, days: 1, features: ['On-demand marketplace account handling', 'Urgent listing edits, pricing & ad tweaks', 'Order, return & claim assistance', 'Editable by Admin anytime'] },
          { tier: 'Daily Handling', name: 'Marketplace Handling & Ads — Daily (₹1,499/day)', price: 1499, monthly: 0, days: 1, features: ['Full-day marketplace account handling', 'Daily order, inventory & return checks', 'Active Sponsored Ads bid monitoring', 'Account health & policy compliance check'] },
          { tier: 'Monthly Handling & Ads', name: 'Full Account Handling & Ads — Monthly (₹14,999/mo)', price: 14999, monthly: 14999, days: 30, features: ['Complete marketplace account management', 'Sponsored Ads setup, optimization & scaling (Ad Spend separate)', 'Order, return, review & account health management', 'Weekly performance & sales growth report'] },
          { tier: 'Monthly All-Inclusive', name: 'Full Account Handling + Ads (With Ad Budget — ₹34,999/mo)', price: 34999, monthly: 34999, days: 30, features: ['Complete marketplace account management', 'Management Fee + Sponsored Ads Budget Included', 'Order, return, review & account health management', 'A+ optimization & weekly sales growth report'] }
        ]
      }
    };

    var existingServices = Repo.findAll('Services');
    if (existingServices.length === 0) {
      for (var s = 0; s < Config.CORE_SERVICES.length; s++) {
        var svc = Config.CORE_SERVICES[s];
        var op = officialPricing[svc.slug] || null;
        var createdSvc = Repo.insert('Services', {
          name: svc.name,
          slug: svc.slug,
          category: svc.category,
          summary: svc.summary,
          description: svc.summary + ' Delivered by Vertex Global Tech with dedicated project management, transparent milestones, and measurable outcomes.',
          featuresJson: JSON.stringify([
            'Dedicated Account & Project Manager',
            'Milestone-Based Execution & Reporting',
            'Quality Assurance & Security Review',
            'Post-Delivery Support & Documentation'
          ]),
          deliverablesJson: JSON.stringify([
            'Discovery & Architecture Blueprint',
            'Production-Ready Deliverables',
            'User & Admin Documentation',
            'Handover & Training Session'
          ]),
          addonsJson: JSON.stringify(op ? op.addons : [
            { name: 'Priority 24/7 SLA Support', price: 4999 },
            { name: 'Dedicated Analytics Dashboard', price: 7999 }
          ]),
          imageUrl: '',
          deliveryTimeline: op ? op.deliveryTimeline : '2 - 6 Weeks',
          duration: 'Project / Retainer',
          isFeatured: s < 6 ? 'true' : 'false',
          status: 'Active'
        }, 'SYSTEM');

        if (op && op.plans && op.plans.length) {
          for (var opIdx = 0; opIdx < op.plans.length; opIdx++) {
            var opp = op.plans[opIdx];
            Repo.insert('ServicePlans', {
              serviceId: createdSvc.id,
              planTier: opp.tier,
              planName: opp.name,
              oneTimePrice: opp.price,
              monthlyPrice: opp.monthly || 0,
              quarterlyPrice: 0,
              yearlyPrice: 0,
              featuresJson: JSON.stringify(opp.features),
              deliveryDays: opp.days,
              status: 'Active'
            }, 'SYSTEM');
          }
          continue;
        }

        if (svc.slug === 'seo-aeo-geo') {
          var seoPlans = [
            { tier: 'Domestic', name: 'Domestic Annual Plan (100% Advance)', price: 30000, days: 365, features: ['Domestic SEO, AEO & GEO Optimization', 'Annual Full Advance Payment (\u20B930,000)', 'Monthly Ranking & AI Visibility Reports'] },
            { tier: 'International', name: 'International Annual Plan (100% Advance)', price: 40000, days: 365, features: ['Global SEO, AEO & GEO Optimization', 'Annual Full Advance Payment (\u20B940,000)', 'Multi-Region Keyword & AI Citation Tracking'] }
          ];
          for (var sp = 0; sp < seoPlans.length; sp++) {
            var spItem = seoPlans[sp];
            Repo.insert('ServicePlans', {
              serviceId: createdSvc.id,
              planTier: spItem.tier,
              planName: spItem.name,
              oneTimePrice: spItem.price,
              monthlyPrice: 0,
              quarterlyPrice: 0,
              yearlyPrice: spItem.price,
              featuresJson: JSON.stringify(spItem.features),
              deliveryDays: spItem.days,
              status: 'Active'
            }, 'SYSTEM');
          }
          continue;
        }
        var basePrice = (s + 1) * 5000 + 10000;
        var tiers = [
          { tier: 'Basic', mult: 1, days: 14, features: ['Core Setup & Configuration', 'Standard Support', '1 Revision Cycle'] },
          { tier: 'Standard', mult: 1.8, days: 28, features: ['Full Custom Implementation', 'Priority Support', '3 Revision Cycles', 'Analytics Integration'] },
          { tier: 'Premium', mult: 3, days: 45, features: ['Enterprise Architecture', 'Dedicated Manager', 'Unlimited Revisions in Scope', 'Custom Integrations & Training'] }
        ];
        for (var t = 0; t < tiers.length; t++) {
          var tr = tiers[t];
          var oneTime = Math.round(basePrice * tr.mult);
          Repo.insert('ServicePlans', {
            serviceId: createdSvc.id,
            planTier: tr.tier,
            planName: tr.tier + ' Plan',
            oneTimePrice: oneTime,
            monthlyPrice: Math.round(oneTime * 0.35),
            quarterlyPrice: Math.round(oneTime * 0.95),
            yearlyPrice: Math.round(oneTime * 3.2),
            featuresJson: JSON.stringify(tr.features),
            deliveryDays: tr.days,
            status: 'Active'
          }, 'SYSTEM');
        }
      }
    } else {
      // Ensure SEO, AEO & GEO service exists in already-seeded DBs
      var seoExists = Repo.findOne('Services', { slug: 'seo-aeo-geo' });
      if (!seoExists) {
        var seoDef = Config.CORE_SERVICES[Config.CORE_SERVICES.length - 1];
        var newSeo = Repo.insert('Services', {
          name: seoDef.name,
          slug: seoDef.slug,
          category: seoDef.category,
          summary: seoDef.summary,
          description: seoDef.summary,
          featuresJson: JSON.stringify(['Technical SEO & Schema', 'Answer Engine Optimization (AEO)', 'Generative Engine Optimization (GEO)', 'Monthly Performance Reports']),
          deliverablesJson: JSON.stringify(['Audit & Keyword Blueprint', 'On-Page & AI Citation Optimization', 'Monthly Analytics Report']),
          addonsJson: JSON.stringify([]),
          imageUrl: '',
          deliveryTimeline: 'Annual (12 Months)',
          duration: 'Yearly',
          isFeatured: 'true',
          status: 'Active'
        }, 'SYSTEM');
        Repo.insert('ServicePlans', { serviceId: newSeo.id, planTier: 'Domestic', planName: 'Domestic Annual Plan (100% Advance)', oneTimePrice: 30000, monthlyPrice: 0, quarterlyPrice: 0, yearlyPrice: 30000, featuresJson: JSON.stringify(['Domestic SEO, AEO & GEO', '100% Advance Yearly']), deliveryDays: 365, status: 'Active' }, 'SYSTEM');
        Repo.insert('ServicePlans', { serviceId: newSeo.id, planTier: 'International', planName: 'International Annual Plan (100% Advance)', oneTimePrice: 40000, monthlyPrice: 0, quarterlyPrice: 0, yearlyPrice: 40000, featuresJson: JSON.stringify(['International SEO, AEO & GEO', '100% Advance Yearly']), deliveryDays: 365, status: 'Active' }, 'SYSTEM');
      }

      // One-time sync of official PDF pricing & add-ons into already-seeded DBs
      var pricingVerKey = 'VGT_OFFICIAL_PRICING_VER';
      var targetPricingVer = '2026-12-27-v9';
      var curPricingVer = '';
      try { curPricingVer = PropertiesService.getScriptProperties().getProperty(pricingVerKey) || ''; } catch (e) {}
      if (curPricingVer !== targetPricingVer) {
        var opSlugs = Object.keys(officialPricing);
        for (var k = 0; k < opSlugs.length; k++) {
          var slugKey = opSlugs[k];
          var opData = officialPricing[slugKey];
          var svcRow = Repo.findOne('Services', { slug: slugKey });
          if (!svcRow) {
            var coreDef = null;
            for (var cd = 0; cd < Config.CORE_SERVICES.length; cd++) {
              if (Config.CORE_SERVICES[cd].slug === slugKey) { coreDef = Config.CORE_SERVICES[cd]; break; }
            }
            if (!coreDef) continue;
            svcRow = Repo.insert('Services', {
              name: coreDef.name,
              slug: coreDef.slug,
              category: coreDef.category,
              summary: coreDef.summary,
              description: coreDef.summary,
              featuresJson: JSON.stringify(['Dedicated Creative Team', 'Fast Turnaround & Revisions', 'HD Delivery']),
              deliverablesJson: JSON.stringify(['Final HD Exports', 'Platform-Ready Formats']),
              addonsJson: JSON.stringify(opData.addons || []),
              imageUrl: '',
              deliveryTimeline: opData.deliveryTimeline || '2 - 6 Weeks',
              duration: 'Project / Retainer',
              isFeatured: 'true',
              status: 'Active'
            }, 'SYSTEM');
          }
          Repo.update('Services', svcRow.id, {
            addonsJson: JSON.stringify(opData.addons || []),
            deliveryTimeline: opData.deliveryTimeline || svcRow.deliveryTimeline
          }, 'SYSTEM');
          var oldPlans = Repo.findAll('ServicePlans', { serviceId: svcRow.id });
          for (var dp = 0; dp < oldPlans.length; dp++) {
            Repo.update('ServicePlans', oldPlans[dp].id, { status: 'Archived' }, 'SYSTEM');
          }
          for (var np = 0; np < (opData.plans || []).length; np++) {
            var npp = opData.plans[np];
            Repo.insert('ServicePlans', {
              serviceId: svcRow.id,
              planTier: npp.tier,
              planName: npp.name,
              oneTimePrice: npp.price,
              monthlyPrice: npp.monthly || 0,
              quarterlyPrice: 0,
              yearlyPrice: npp.days === 365 ? npp.price : 0,
              featuresJson: JSON.stringify(npp.features || []),
              deliveryDays: npp.days || 30,
              status: 'Active'
            }, 'SYSTEM');
          }
        }
        try { PropertiesService.getScriptProperties().setProperty(pricingVerKey, targetPricingVer); } catch (e) {}
      }
    }

    // 3. Seed Master Service Agreement v1.0 (Full Vertex Global Tech Service Agreement)
    var msaHtml = '<table width="100%" cellpadding="0" cellspacing="0" style="border-bottom:2.5px solid #0f172a;padding-bottom:14px;margin-bottom:18px;"><tr>' +
      '<td width="64" valign="middle"><svg xmlns="http://www.w3.org/2000/svg" width="54" height="54" viewBox="0 0 64 64"><circle cx="32" cy="32" r="30" fill="#0f172a" stroke="#1d4ed8" stroke-width="3"/><text x="32" y="39" text-anchor="middle" font-family="Arial,sans-serif" font-size="22" font-weight="bold" fill="#ffffff">VG</text></svg></td>' +
      '<td valign="middle"><h2 style="margin:0;font-size:20px;color:#0f172a;">VERTEX GLOBAL TECH &mdash; SERVICE AGREEMENT (v1.0)</h2>' +
      '<div style="font-size:12px;color:#475569;margin-top:3px;">Global Vision. Vertex Precision. | vertexglobaltech.in | +91 96645 23986 | connectvertexglobal2209@gmail.com</div></td>' +
      '</tr></table>' +
      '<p><strong>Provider:</strong> Vertex Global Tech | Ahmedabad, Gujarat, India | +91 9664523986 | connectvertexglobal2209@gmail.com | vertexglobaltech.in</p>' +
      '<h4>1. SERVICES</h4>' +
      '<p>This Master Service Agreement (&ldquo;Agreement&rdquo;) governs services ordered by Client via approved Quotations/Work Orders, including: Website Development, Mobile App Development, UI/UX Development, Application Development, ERP / Odoo Customization &amp; Implementation, Marketplace Management, VerifyBoost / WhatsApp API Services, Social Media &amp; Digital Marketing, Meta Ads, Google Ads, SEO, AEO &amp; GEO Services, and Custom Business Solutions.</p>' +
      '<h4>2. PROJECT SCOPE</h4>' +
      '<p>Detailed scope will be defined as per the Client&rsquo;s requirements and mutually agreed in writing. Any additional work or requirement outside the agreed scope will be chargeable and will be undertaken only after approval of the additional charges.</p>' +
      '<h4>3. PROJECT TIMELINE</h4>' +
      '<p>The project timeline depends on timely receipt of required content, images, information, access, approvals and feedback from the Client. Delays in these may result in a corresponding extension of the completion timeline.</p>' +
      '<h4>4. PAYMENT TERMS</h4>' +
      '<p><strong>Project-Based Services:</strong> 50% Advance Payment before project commencement; 25% Milestone Payment after completion of the agreed milestone; 25% Final Payment before final delivery, website/app launch or handover. All outstanding payments must be cleared before go-live or handover.</p>' +
      '<p><strong>Full Advance Payment Services:</strong> 100% of the agreed service fee must be paid before work starts for Digital &amp; Social Media Marketing, Google Ads &amp; Management, Marketplace Management and VerifyBoost / WhatsApp API services. <strong>SEO, AEO &amp; GEO Services</strong> are provided on an annual basis with <strong>100% Full Advance Payment</strong> before the annual service period begins (Domestic: <strong>\u20B930,000/year</strong> | International: <strong>\u20B940,000/year</strong>, or as specified in the approved quotation).</p>' +
      '<p><strong>Service-Specific Payment &amp; Adjustment Policy:</strong> Every payment is allocated exclusively to the service, project, package and billing period stated in the approved quotation, invoice or payment confirmation. Payments cannot be transferred, adjusted, exchanged, carried forward or used as credit for another service, project, package or future billing period without prior written approval.</p>' +
      '<p><strong>Previous Outstanding Payment Policy:</strong> Any pending or overdue amount from a previous service, project, invoice or billing period must be paid in full before starting a new service, project or package.</p>' +
      '<h4>5. CLIENT RESPONSIBILITIES</h4>' +
      '<ul><li>Provide required images, content, details and access on time.</li><li>Give timely approvals, feedback and confirmations.</li><li>Ensure that the materials and information supplied are accurate and authorized for use.</li></ul>' +
      '<h4>6. CONFIDENTIALITY</h4>' +
      '<p>Both parties agree to keep confidential all non-public project, business and client information shared during the engagement and not disclose it to third parties without permission, except where disclosure is required by law.</p>' +
      '<h4>7. OWNERSHIP</h4>' +
      '<p>Final ownership of the agreed project deliverables will be transferred to the Client only after full payment has been received. Until then, the deliverables remain the property of Vertex Global Tech.</p>' +
      '<h4>8. CANCELLATION, NO-REFUND &amp; NO-CREDIT POLICY</h4>' +
      '<p><strong>8.1</strong> All payments made to Vertex Global Tech are final and non-refundable, except where a refund or other remedy is required under applicable law. Once received, payments will not be refunded, reversed, reimbursed or issued as cash or account credit.</p>' +
      '<p><strong>8.2</strong> Cancellation or discontinuation by the Client does not create any right to a refund, partial refund, pro-rata refund, service credit or adjustment. Unused entitlements for monthly/fixed-period services are not refunded or carried forward unless expressly agreed in writing.</p>' +
      '<p><strong>8.3</strong> Payments are service-specific and non-transferable between services, packages, or billing periods.</p>' +
      '<p><strong>8.4</strong> Third-party expenses (ad spend, platform charges, domain/hosting, software subscriptions, API/messaging charges, plugins, stock assets) are non-refundable once incurred.</p>' +
      '<p><strong>8.5</strong> If Vertex Global Tech is unable to provide a contracted service for reasons solely attributable to Vertex Global Tech, the parties will discuss a reasonable resolution subject to applicable law.</p>' +
      '<p><strong>8.6</strong> Any exception or goodwill adjustment requires prior written approval by an authorized representative of Vertex Global Tech.</p>' +
      '<p><strong>8.7</strong> By signing below, the Client confirms they have read, understood and accepted the service details, payment terms, service-specific payment restriction, and cancellation / no-refund policy.</p>';

    var existingAgreements = Repo.findAll('AgreementVersions');
    if (existingAgreements.length === 0) {
      Repo.insert('AgreementVersions', {
        versionNumber: '1.0',
        title: 'Vertex Global Tech Service Agreement v1.0',
        contentHtml: msaHtml,
        contentHash: Utils.sha256Hex(msaHtml),
        effectiveDate: Utils.nowIso(),
        status: 'Active'
      }, 'SYSTEM');
    } else if (existingAgreements[0].contentHtml.indexOf('CANCELLATION, NO-REFUND') === -1 || existingAgreements[0].contentHtml.indexOf('30,000') === -1) {
      Repo.update('AgreementVersions', existingAgreements[0].id, {
        title: 'Vertex Global Tech Service Agreement v1.0',
        contentHtml: msaHtml,
        contentHash: Utils.sha256Hex(msaHtml)
      }, 'SYSTEM');
    }

    // 4. Seed Default SystemSettings
    var existingSettings = Repo.findAll('SystemSettings');
    if (existingSettings.length === 0) {
      var defaults = [
        { key: 'company_name', val: Config.APP_NAME, cat: 'Company', sec: 'false', desc: 'Company display name' },
        { key: 'company_tagline', val: Config.TAGLINE, cat: 'Company', sec: 'false', desc: 'Company tagline' },
        { key: 'company_phone', val: Config.CONTACT_PHONE, cat: 'Company', sec: 'false', desc: 'Primary contact phone' },
        { key: 'company_email', val: Config.CONTACT_EMAIL, cat: 'Company', sec: 'false', desc: 'Primary contact email' },
        { key: 'company_website', val: Config.WEBSITE_URL, cat: 'Company', sec: 'false', desc: 'Official brand website' },
        { key: 'default_tax_rate', val: '18', cat: 'Finance', sec: 'false', desc: 'Default GST percentage' },
        { key: 'invoice_prefix', val: 'VGT-INV', cat: 'Finance', sec: 'false', desc: 'Invoice numbering prefix' },
        { key: 'currency_symbol', val: '\u20B9', cat: 'Finance', sec: 'false', desc: 'Currency symbol' },
        { key: 'company_upi_id', val: '', cat: 'Finance', sec: 'false', desc: 'Merchant UPI ID (VPA) for dynamic QR payments' },
        { key: 'company_gstin', val: '', cat: 'Finance', sec: 'false', desc: 'Vertex Global Tech GSTIN (optional)' },
        { key: 'drive_root_folder_name', val: Config.DRIVE_ROOT_NAME, cat: 'Drive', sec: 'false', desc: 'Root Google Drive folder name' },
        { key: 'shared_drive_id', val: '', cat: 'Drive', sec: 'false', desc: 'Optional Google Shared Drive ID' },
        { key: 'chat_poll_interval_ms', val: '8000', cat: 'Chat', sec: 'false', desc: 'Client polling interval in milliseconds' },
        { key: 'whatsapp_api_enabled', val: 'false', cat: 'Notifications', sec: 'false', desc: 'Enable WhatsApp Business API notifications' }
      ];
      for (var d = 0; d < defaults.length; d++) {
        Repo.insert('SystemSettings', {
          settingKey: defaults[d].key,
          settingValue: defaults[d].val,
          category: defaults[d].cat,
          isSecret: defaults[d].sec,
          description: defaults[d].desc
        }, 'SYSTEM');
      }
    } else {
      var curSetting = Repo.findOne('SystemSettings', { settingKey: 'currency_symbol' });
      if (curSetting && String(curSetting.settingValue || '').indexOf('\u00e2') === 0) {
        Repo.update('SystemSettings', curSetting.id, { settingValue: '\u20B9' }, 'SYSTEM');
      }
      if (!Repo.findOne('SystemSettings', { settingKey: 'company_upi_id' })) {
        Repo.insert('SystemSettings', {
          settingKey: 'company_upi_id',
          settingValue: '',
          category: 'Finance',
          isSecret: 'false',
          description: 'Merchant UPI ID (VPA) for dynamic QR payments'
        }, 'SYSTEM');
      }
      if (!Repo.findOne('SystemSettings', { settingKey: 'company_gstin' })) {
        Repo.insert('SystemSettings', {
          settingKey: 'company_gstin',
          settingValue: '',
          category: 'Finance',
          isSecret: 'false',
          description: 'Vertex Global Tech GSTIN (optional)'
        }, 'SYSTEM');
      }
    }

    // 5. Bootstrap Super Admin if Users table is empty
    var existingUsers = Repo.findAll('Users');
    if (existingUsers.length === 0) {
      var props = PropertiesService.getScriptProperties();
      var bootstrapPass = props.getProperty('VGT_BOOTSTRAP_ADMIN_PASS');
      if (!bootstrapPass) {
        bootstrapPass = 'VGT-' + Utils.generateId('ADM');
        Utils.logInfo('BOOTSTRAP_SUPER_ADMIN', {
          email: Config.CONTACT_EMAIL,
          temporaryPassword: bootstrapPass,
          note: 'Change immediately after first login'
        });
      }
      var salt = Utils.generateId('SLT');
      var hash = Security.hashPassword(bootstrapPass, salt);
      Repo.insert('Users', {
        email: Config.CONTACT_EMAIL.toLowerCase(),
        passwordHash: hash,
        passwordSalt: salt,
        fullName: 'Vertex Super Admin',
        role: Config.ROLES.SUPER_ADMIN,
        clientId: '',
        phone: Config.CONTACT_PHONE,
        status: 'Active',
        lastLoginAt: ''
      }, 'SYSTEM');
    }

    try {
      PropertiesService.getScriptProperties().setProperty('VGT_SEEDED_V2', '1');
    } catch (e) {}
    Repo._seeded = true;
    return { seeded: true };
  }
};
