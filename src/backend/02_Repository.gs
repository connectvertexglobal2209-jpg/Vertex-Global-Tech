/**
 * 02_Repository.gs
 * Repository / Data-Access Layer (DAL) over Google Sheets.
 * Designed so the persistence backend can be swapped (e.g., to Firestore or Cloud SQL)
 * without rewriting business logic modules.
 */

var Repo = {
  _ss: null,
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
    var ss = Repo.getSpreadsheet();
    var sheet = ss.getSheetByName(tableName);
    if (!sheet) {
      sheet = ss.insertSheet(tableName);
      sheet.getRange(1, 1, 1, cols.length).setValues([cols]);
      sheet.setFrozenRows(1);
    }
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
          if (rows[j][key] !== predicateOrFilter[key]) {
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

  seedInitialData: function () {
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
    var existingServices = Repo.findAll('Services');
    if (existingServices.length === 0) {
      for (var s = 0; s < Config.CORE_SERVICES.length; s++) {
        var svc = Config.CORE_SERVICES[s];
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
          addonsJson: JSON.stringify([
            { name: 'Priority 24/7 SLA Support', price: 4999 },
            { name: 'Dedicated Analytics Dashboard', price: 7999 }
          ]),
          imageUrl: '',
          deliveryTimeline: '2 - 6 Weeks',
          duration: 'Project / Retainer',
          isFeatured: s < 6 ? 'true' : 'false',
          status: 'Active'
        }, 'SYSTEM');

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
    }

    // 3. Seed Master Service Agreement v1.0
    var existingAgreements = Repo.findAll('AgreementVersions');
    if (existingAgreements.length === 0) {
      var msaHtml = '<h2>VERTEX GLOBAL TECH — MASTER SERVICE AGREEMENT (v1.0)</h2>' +
        '<p><strong>Provider:</strong> Vertex Global Tech ("Provider"), Contact: +91 96645 23986, Email: connectvertexglobal2209@gmail.com</p>' +
        '<p><strong>1. Scope & Service Orders:</strong> This Master Service Agreement ("MSA") governs all digital engineering, marketing, consulting, and software services ordered by Client through approved Quotations or Work Orders. Client executes this MSA once during onboarding; subsequent services are governed by service-specific Quotations referencing this MSA.</p>' +
        '<p><strong>2. Deliverables & Acceptance:</strong> Provider will deliver services per the milestones and specifications in each accepted Quotation. Client agrees to review deliverables within 7 business days of submission.</p>' +
        '<p><strong>3. Fees & Payment Terms:</strong> Fees, taxes (including GST where applicable), and payment schedules are defined in each Quotation and Invoice. Invoices are payable per the stated due date.</p>' +
        '<p><strong>4. Confidentiality & Data Security:</strong> Both parties agree to maintain strict confidentiality of proprietary business data, credentials, and client materials.</p>' +
        '<p><strong>5. Intellectual Property:</strong> Upon full payment of applicable fees, Client receives the agreed license or ownership rights to custom deliverables specified in the Work Order.</p>' +
        '<p><strong>6. Electronic Acceptance:</strong> By accepting this Agreement electronically, Client confirms authority to bind the organization and consents to electronic recordkeeping under applicable law.</p>';

      Repo.insert('AgreementVersions', {
        versionNumber: '1.0',
        title: 'Vertex Global Tech Master Service Agreement v1.0',
        contentHtml: msaHtml,
        contentHash: Utils.sha256Hex(msaHtml),
        effectiveDate: Utils.nowIso(),
        status: 'Active'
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
        { key: 'default_tax_rate', val: '18', cat: 'Finance', sec: 'false', desc: 'Default GST percentage' },
        { key: 'invoice_prefix', val: 'VGT-INV', cat: 'Finance', sec: 'false', desc: 'Invoice numbering prefix' },
        { key: 'currency_symbol', val: '\u20B9', cat: 'Finance', sec: 'false', desc: 'Currency symbol' },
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

    return { seeded: true };
  }
};
