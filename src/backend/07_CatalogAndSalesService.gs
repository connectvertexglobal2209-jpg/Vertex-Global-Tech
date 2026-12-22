/**
 * 07_CatalogAndSalesService.gs
 * Dynamic Services & Pricing Catalog, Client Inquiries, and Quotations / Work Orders.
 */

var CatalogService = {
  listServices: function (includeInactive) {
    var services = Repo.findAll('Services', function (s) {
      return includeInactive ? true : s.status === 'Active';
    });
    var plans = Repo.findAll('ServicePlans', function (p) {
      return includeInactive ? true : p.status === 'Active';
    });
    var plansBySvc = {};
    for (var i = 0; i < plans.length; i++) {
      var sid = plans[i].serviceId;
      if (!plansBySvc[sid]) plansBySvc[sid] = [];
      plansBySvc[sid].push(plans[i]);
    }
    return services.map(function (s) {
      var copy = Object.assign({}, s);
      copy.features = Utils.parseJsonSafe(s.featuresJson, []);
      copy.deliverables = Utils.parseJsonSafe(s.deliverablesJson, []);
      copy.addons = Utils.parseJsonSafe(s.addonsJson, []);
      copy.plans = plansBySvc[s.id] || [];
      return copy;
    });
  },

  saveService: function (user, payload, requestId) {
    var name = Utils.cleanString(payload.name, 140);
    if (!name) throw new Error('VALIDATION_ERROR: Service name is required.');
    var slug = Utils.cleanString(payload.slug || name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), 140);
    var data = {
      name: name,
      slug: slug,
      category: Utils.cleanString(payload.category || 'General', 80),
      summary: Utils.cleanString(payload.summary, 400),
      description: Utils.cleanString(payload.description, 4000),
      featuresJson: JSON.stringify(payload.features || []),
      deliverablesJson: JSON.stringify(payload.deliverables || []),
      addonsJson: JSON.stringify(payload.addons || []),
      imageUrl: Utils.cleanString(payload.imageUrl, 300),
      deliveryTimeline: Utils.cleanString(payload.deliveryTimeline || '2 - 4 Weeks', 80),
      duration: Utils.cleanString(payload.duration || 'Project', 80),
      isFeatured: payload.isFeatured ? 'true' : 'false',
      status: payload.status || 'Active'
    };

    var saved;
    if (payload.id) {
      saved = Repo.update('Services', payload.id, data, user.id);
    } else {
      saved = Repo.insert('Services', data, user.id);
    }
    Security.logActivity(user, payload.id ? 'UPDATE_SERVICE' : 'CREATE_SERVICE', 'Service', saved.id, name, requestId);
    return saved;
  },

  saveServicePlan: function (user, payload, requestId) {
    if (!payload.serviceId || !payload.planName) {
      throw new Error('VALIDATION_ERROR: serviceId and planName are required.');
    }
    var data = {
      serviceId: payload.serviceId,
      planTier: Utils.cleanString(payload.planTier || 'Custom', 40),
      planName: Utils.cleanString(payload.planName, 80),
      oneTimePrice: Utils.roundMoney(payload.oneTimePrice),
      monthlyPrice: Utils.roundMoney(payload.monthlyPrice),
      quarterlyPrice: Utils.roundMoney(payload.quarterlyPrice),
      yearlyPrice: Utils.roundMoney(payload.yearlyPrice),
      featuresJson: JSON.stringify(payload.features || []),
      deliveryDays: Utils.toNumber(payload.deliveryDays, 14),
      status: payload.status || 'Active'
    };
    var saved = payload.id
      ? Repo.update('ServicePlans', payload.id, data, user.id)
      : Repo.insert('ServicePlans', data, user.id);
    Security.logActivity(user, 'SAVE_SERVICE_PLAN', 'ServicePlan', saved.id, data.planName, requestId);
    return saved;
  },

  deleteService: function (user, serviceId, requestId) {
    var svc = Repo.findById('Services', serviceId);
    if (!svc) throw new Error('NOT_FOUND: Service not found.');
    var plans = Repo.findAll('ServicePlans', { serviceId: serviceId });
    for (var i = 0; i < plans.length; i++) {
      Repo.remove('ServicePlans', plans[i].id);
    }
    Repo.remove('Services', serviceId);
    Security.logActivity(user, 'DELETE_SERVICE', 'Service', serviceId, svc.name, requestId);
    return { deleted: true };
  },

  deletePlan: function (user, planId, requestId) {
    var p = Repo.findById('ServicePlans', planId);
    if (!p) throw new Error('NOT_FOUND: Plan not found.');
    Repo.remove('ServicePlans', planId);
    Security.logActivity(user, 'DELETE_SERVICE_PLAN', 'ServicePlan', planId, p.planName, requestId);
    return { deleted: true };
  }
};

var InquiryService = {
  createInquiry: function (user, payload, requestId) {
    var clientId = user.role === Config.ROLES.CLIENT ? user.clientId : payload.clientId;
    Security.assertClientAccess(user, clientId);
    var client = Repo.findById('Clients', clientId);
    if (!client) throw new Error('NOT_FOUND: Client record not found.');

    var service = Repo.findById('Services', payload.serviceId);
    if (!service) throw new Error('VALIDATION_ERROR: Valid service selection is required.');
    var plan = payload.planId ? Repo.findById('ServicePlans', payload.planId) : null;

    var seq = Repo.nextSequence('INQUIRY');
    var inquiryCode = Utils.formatSequenceCode('INQ', seq, 6);

    var inquiry = Repo.insert('Inquiries', {
      inquiryCode: inquiryCode,
      clientId: clientId,
      serviceId: service.id,
      serviceName: service.name,
      planId: plan ? plan.id : '',
      planName: plan ? plan.planName : 'Custom',
      billingCycle: Utils.cleanString(payload.billingCycle || 'oneTime', 30),
      requirements: Utils.cleanString(payload.requirements, 4000),
      agreementId: client.agreementId || '',
      assignedStaffId: client.assignedStaffId || '',
      internalNotes: '',
      rejectionReason: '',
      status: 'New'
    }, user.id);

    if (payload.attachments && payload.attachments.length) {
      for (var i = 0; i < payload.attachments.length; i++) {
        var att = payload.attachments[i];
        var up = DriveService.queueUpload({
          clientId: clientId,
          entityType: 'Inquiry',
          entityId: inquiry.id,
          categoryFolder: '03_INQUIRIES',
          fileName: att.fileName,
          mimeType: att.mimeType,
          base64Data: att.base64Data
        }, user.id);
        Repo.insert('InquiryAttachments', {
          inquiryId: inquiry.id,
          clientId: clientId,
          documentId: up.document.id,
          fileName: att.fileName,
          mimeType: att.mimeType,
          fileSize: up.document.fileSize,
          status: up.document.uploadStatus
        }, user.id);
      }
    }

    Security.logActivity(user, 'CREATE_INQUIRY', 'Inquiry', inquiry.id, inquiryCode + ' for ' + service.name, requestId);
    NotificationService.notifyAdmins(
      'NEW_INQUIRY',
      'New Inquiry: ' + inquiryCode,
      client.companyName + ' submitted an inquiry for ' + service.name + '.',
      'Inquiry',
      inquiry.id
    );

    return inquiry;
  },

  listInquiries: function (user, filters) {
    var all = Repo.findAll('Inquiries', function (inq) {
      if (user.role === Config.ROLES.CLIENT) return inq.clientId === user.clientId;
      if (filters && filters.status && inq.status !== filters.status) return false;
      if (filters && filters.clientId && inq.clientId !== filters.clientId) return false;
      return true;
    }, { sortBy: 'createdAt', sortDir: 'desc' });

    if (user.role === Config.ROLES.CLIENT) {
      all = all.map(function (i) {
        var copy = Object.assign({}, i);
        delete copy.internalNotes;
        return copy;
      });
    }
    return filters && filters.page ? Utils.paginate(all, filters.page, filters.pageSize || 25) : all;
  },

  updateInquiry: function (user, inquiryId, payload, requestId) {
    var inq = Repo.findById('Inquiries', inquiryId);
    if (!inq) throw new Error('NOT_FOUND: Inquiry not found.');
    var patch = {};
    if (payload.status && Config.STATUSES.INQUIRY.indexOf(payload.status) !== -1) patch.status = payload.status;
    if (payload.assignedStaffId !== undefined) patch.assignedStaffId = Utils.cleanString(payload.assignedStaffId, 40);
    if (payload.internalNotes !== undefined) patch.internalNotes = Utils.cleanString(payload.internalNotes, 3000);
    if (payload.rejectionReason !== undefined) patch.rejectionReason = Utils.cleanString(payload.rejectionReason, 1000);
    var updated = Repo.update('Inquiries', inquiryId, patch, user.id);
    Security.logActivity(user, 'UPDATE_INQUIRY', 'Inquiry', inquiryId, 'Status: ' + updated.status, requestId);
    return updated;
  },

  updateSeoTargets: function (user, inquiryId, targetLocations, requestId) {
    var inq = Repo.findById('Inquiries', inquiryId);
    if (!inq) throw new Error('NOT_FOUND: Inquiry not found.');
    Security.assertClientAccess(user, inq.clientId);
    var cleanTargets = Utils.cleanString(targetLocations, 1000);
    if (!cleanTargets) throw new Error('VALIDATION_ERROR: Please enter at least one target city or country.');

    var baseReq = String(inq.requirements || '').replace(/\n?\[SEO Target Locations:[\s\S]*?\]/g, '').trim();
    var newReq = (baseReq ? baseReq + '\n' : '') + '[SEO Target Locations: ' + cleanTargets + ']';
    var updated = Repo.update('Inquiries', inquiryId, { requirements: newReq }, user.id);
    Security.logActivity(user, 'UPDATE_SEO_TARGETS', 'Inquiry', inquiryId, 'Targets: ' + cleanTargets, requestId);
    NotificationService.notifyAdmins(
      'SEO_TARGETS_UPDATED',
      'SEO Target Locations Updated: ' + inq.inquiryCode,
      'Client updated target locations: ' + cleanTargets,
      'Inquiry',
      inquiryId
    );
    return updated;
  }
};

var QuotationService = {
  createQuotation: function (user, payload, requestId) {
    var client = Repo.findById('Clients', payload.clientId);
    if (!client) throw new Error('NOT_FOUND: Client not found.');
    var items = payload.items || [];
    if (!items.length) throw new Error('VALIDATION_ERROR: At least one line item is required.');

    var subtotal = 0;
    var computedItems = [];
    for (var i = 0; i < items.length; i++) {
      var qty = Math.max(1, Utils.toNumber(items[i].quantity, 1));
      var unitPrice = Math.max(0, Utils.roundMoney(items[i].unitPrice));
      var disc = Math.max(0, Utils.roundMoney(items[i].discount));
      var lineTotal = Utils.roundMoney(qty * unitPrice - disc);
      subtotal = Utils.roundMoney(subtotal + lineTotal);
      computedItems.push({
        serviceId: items[i].serviceId || '',
        description: Utils.cleanString(items[i].description, 300),
        quantity: qty,
        unitPrice: unitPrice,
        discount: disc,
        lineTotal: lineTotal
      });
    }

    var discountAmount = Math.max(0, Utils.roundMoney(payload.discountAmount));
    var taxable = Math.max(0, Utils.roundMoney(subtotal - discountAmount));
    var taxRate = Utils.toNumber(payload.taxRate, 18);
    var taxAmount = Utils.roundMoney(taxable * (taxRate / 100));
    var totalAmount = Utils.roundMoney(taxable + taxAmount);

    var seq = Repo.nextSequence('QUOTATION');
    var quotationCode = Utils.formatSequenceCode('QT', seq, 6);

    var quote = Repo.insert('Quotations', {
      quotationCode: quotationCode,
      inquiryId: payload.inquiryId || '',
      clientId: client.id,
      agreementId: client.agreementId || '',
      title: Utils.cleanString(payload.title || 'Service Quotation ' + quotationCode, 180),
      subtotal: subtotal,
      discountAmount: discountAmount,
      taxRate: taxRate,
      taxAmount: taxAmount,
      totalAmount: totalAmount,
      validUntil: payload.validUntil || Utils.addHoursIso(24 * 15),
      paymentTerms: Utils.cleanString(payload.paymentTerms || '50% Advance, 50% Upon Delivery', 500),
      milestonesJson: JSON.stringify(payload.milestones || []),
      deliverablesJson: JSON.stringify(payload.deliverables || []),
      pricingSnapshotJson: JSON.stringify({ items: computedItems, taxRate: taxRate, capturedAt: Utils.nowIso() }),
      driveFileId: '',
      clientFeedback: '',
      status: payload.sendImmediately === false ? 'Draft' : 'Sent'
    }, user.id);

    for (var j = 0; j < computedItems.length; j++) {
      Repo.insert('QuotationItems', Object.assign({ quotationId: quote.id }, computedItems[j]), user.id);
    }

    // Generate Quotation PDF and store in Drive
    try {
      var rowsHtml = computedItems.map(function (it) {
        return '<tr><td>' + Utils.escapeHtml(it.description) + '</td><td>' + it.quantity + '</td><td>₹' + it.unitPrice + '</td><td>₹' + it.lineTotal + '</td></tr>';
      }).join('');
      var html = '<html><body style="font-family:Arial,sans-serif;padding:28px;color:#0f172a;background:#fff;">' +
        '<table width="100%" cellpadding="0" cellspacing="0" style="border-bottom:2.5px solid #0f172a;padding-bottom:14px;margin-bottom:18px;"><tr>' +
        '<td width="64" valign="middle"><svg xmlns="http://www.w3.org/2000/svg" width="54" height="54" viewBox="0 0 64 64"><circle cx="32" cy="32" r="30" fill="#0f172a" stroke="#1d4ed8" stroke-width="3"/><text x="32" y="39" text-anchor="middle" font-family="Arial,sans-serif" font-size="22" font-weight="bold" fill="#ffffff">VG</text></svg></td>' +
        '<td valign="middle"><h2 style="margin:0;font-size:20px;color:#0f172a;">' + Config.APP_NAME + ' &mdash; QUOTATION ' + quotationCode + '</h2>' +
        '<div style="font-size:12px;color:#475569;margin-top:3px;">Global Vision. Vertex Precision. | vertexglobaltech.in | +91 96645 23986 | connectvertexglobal2209@gmail.com</div></td>' +
        '</tr></table>' +
        '<p><strong>Client:</strong> ' + Utils.escapeHtml(client.companyName) + ' (' + client.clientCode + ')</p>' +
        '<p><strong>Title:</strong> ' + Utils.escapeHtml(quote.title) + '</p>' +
        '<table border="1" cellpadding="8" cellspacing="0" width="100%"><thead><tr><th>Description</th><th>Qty</th><th>Unit Price</th><th>Total</th></tr></thead><tbody>' +
        rowsHtml + '</tbody></table>' +
        '<p><strong>Subtotal:</strong> ₹' + subtotal + ' | <strong>Tax (' + taxRate + '%):</strong> ₹' + taxAmount + ' | <strong>Total:</strong> ₹' + totalAmount + '</p>' +
        '<p><strong>Payment Terms:</strong> ' + Utils.escapeHtml(quote.paymentTerms) + '</p>' +
        '</body></html>';
      var blob = HtmlService.createHtmlOutput(html).getAs('application/pdf');
      var up = DriveService.queueUpload({
        clientId: client.id,
        entityType: 'Quotation',
        entityId: quote.id,
        categoryFolder: '04_QUOTATIONS',
        fileName: quotationCode + '_' + client.clientCode + '.pdf',
        mimeType: 'application/pdf',
        base64Data: Utilities.base64Encode(blob.getBytes())
      }, user.id);
      if (up.document && up.document.driveFileId) {
        quote = Repo.update('Quotations', quote.id, { driveFileId: up.document.driveFileId }, user.id);
      }
    } catch (e) {
      Utils.logError('QuotationService.createQuotation.pdf', e, requestId);
    }

    if (payload.inquiryId) {
      Repo.update('Inquiries', payload.inquiryId, { status: 'Quotation Sent' }, user.id);
    }

    Security.logActivity(user, 'CREATE_QUOTATION', 'Quotation', quote.id, quotationCode + ' for ' + client.companyName, requestId);
    if (quote.status === 'Sent') {
      NotificationService.notifyUser(
        client.userId,
        'QUOTATION_SENT',
        'New Quotation: ' + quotationCode,
        'Vertex Global Tech has sent quotation ' + quotationCode + ' (Total: ₹' + totalAmount + ').',
        'Quotation',
        quote.id,
        'QT_' + quote.id
      );
    }
    return quote;
  },

  listQuotations: function (user, filters) {
    var list = Repo.findAll('Quotations', function (q) {
      if (user.role === Config.ROLES.CLIENT) return q.clientId === user.clientId;
      if (filters && filters.clientId && q.clientId !== filters.clientId) return false;
      if (filters && filters.status && q.status !== filters.status) return false;
      return true;
    }, { sortBy: 'createdAt', sortDir: 'desc' });
    return list;
  },

  getQuotationDetail: function (user, quotationId) {
    var quote = Repo.findById('Quotations', quotationId);
    if (!quote) throw new Error('NOT_FOUND: Quotation not found.');
    Security.assertClientAccess(user, quote.clientId);
    var items = Repo.findAll('QuotationItems', { quotationId: quotationId });
    var client = Repo.findById('Clients', quote.clientId);
    return { quotation: quote, items: items, client: client };
  },

  respondToQuotation: function (user, quotationId, payload, requestId) {
    var quote = Repo.findById('Quotations', quotationId);
    if (!quote) throw new Error('NOT_FOUND: Quotation not found.');
    Security.assertClientAccess(user, quote.clientId);

    var decision = payload.decision; // 'Accept' | 'Reject' | 'Request Changes'
    var feedback = Utils.cleanString(payload.feedback, 1000);

    if (decision === 'Accept') {
      if (quote.status === 'Accepted') return { quotation: quote, alreadyAccepted: true };
      var updated = Repo.update('Quotations', quotationId, { status: 'Accepted', clientFeedback: feedback }, user.id);
      if (quote.inquiryId) {
        Repo.update('Inquiries', quote.inquiryId, { status: 'Converted' }, user.id);
      }

      // Automatically create Project / Work Order without duplicating Client
      var items = Repo.findAll('QuotationItems', { quotationId: quotationId });
      var primaryServiceId = items.length ? items[0].serviceId : '';
      var svc = primaryServiceId ? Repo.findById('Services', primaryServiceId) : null;
      var milestones = Utils.parseJsonSafe(quote.milestonesJson, []);
      var project = ProjectService.createProjectInternal({
        clientId: quote.clientId,
        quotationId: quote.id,
        serviceId: primaryServiceId,
        serviceName: svc ? svc.name : 'Custom Engagement',
        projectName: quote.title,
        budget: quote.totalAmount,
        deliverables: Utils.parseJsonSafe(quote.deliverablesJson, []),
        milestones: milestones
      }, user.id, requestId);

      // Automation: Create starter tasks from milestones, initial advance invoice, and project chat thread
      var autoTasks = [];
      for (var mt = 0; mt < milestones.length; mt++) {
        var mTitle = typeof milestones[mt] === 'string' ? milestones[mt] : (milestones[mt].title || ('Milestone ' + (mt + 1)));
        try {
          autoTasks.push(TaskService.createTask(user, { projectId: project.id, title: mTitle, priority: 'Medium' }, requestId));
        } catch (e) {}
      }

      var autoInvoice = null;
      try {
        var isFullAdvance = svc && /seo-aeo-geo|social-media|meta-ads|google-ads|marketplace|verifyboost|whatsapp/i.test(svc.slug || '');
        var advPct = isFullAdvance ? 1 : 0.5;
        var advLabel = isFullAdvance ? '100% Advance Payment — ' : '50% Advance Payment — ';
        var invItems = items.map(function (it) {
          return {
            description: advLabel + it.description,
            quantity: it.quantity,
            unitPrice: Utils.roundMoney(Utils.toNumber(it.unitPrice, 0) * advPct)
          };
        });
        autoInvoice = InvoiceService.createInvoice(user, {
          clientId: quote.clientId,
          projectId: project.id,
          quotationId: quote.id,
          taxRate: quote.taxRate,
          items: invItems,
          paymentTerms: isFullAdvance ? '100% Advance Before Commencement' : '50% Advance Before Commencement'
        }, requestId);
      } catch (e) {
        Utils.logError('QuotationService.respondToQuotation.autoInvoice', e, requestId);
      }

      try {
        ChatService.createOrGetClientConversation(user, {
          clientId: quote.clientId,
          projectId: project.id,
          subject: project.projectCode + ' — ' + project.projectName
        }, requestId);
      } catch (e) {}

      Security.audit(user, 'QUOTATION_ACCEPTED', 'Quotation', quotationId, { projectId: project.id, invoiceId: autoInvoice ? autoInvoice.id : '' }, 'INFO', requestId);
      NotificationService.notifyAdmins(
        'QUOTATION_ACCEPTED',
        'Quotation Accepted: ' + quote.quotationCode,
        'Client accepted ' + quote.quotationCode + '. Project ' + project.projectCode + ', starter tasks, and advance invoice created automatically.',
        'Quotation',
        quotationId
      );
      return { quotation: updated, project: project, invoice: autoInvoice, tasksCount: autoTasks.length };
    }

    if (decision === 'Reject') {
      if (!feedback) throw new Error('VALIDATION_ERROR: Please provide a reason for rejecting the quotation.');
      var rej = Repo.update('Quotations', quotationId, { status: 'Rejected', clientFeedback: feedback }, user.id);
      if (quote.inquiryId) Repo.update('Inquiries', quote.inquiryId, { status: 'Rejected', rejectionReason: feedback }, user.id);
      Security.logActivity(user, 'REJECT_QUOTATION', 'Quotation', quotationId, feedback, requestId);
      return { quotation: rej };
    }

    if (decision === 'Request Changes') {
      var chg = Repo.update('Quotations', quotationId, { status: 'Changes Requested', clientFeedback: feedback }, user.id);
      Security.logActivity(user, 'REQUEST_QUOTE_CHANGES', 'Quotation', quotationId, feedback, requestId);
      return { quotation: chg };
    }

    throw new Error('VALIDATION_ERROR: Invalid decision.');
  }
};
