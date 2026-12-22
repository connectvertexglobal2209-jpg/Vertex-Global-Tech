/**
 * 10_FinanceService.gs
 * Invoice Generation, Numbering, Tax/Discounts, Partial/Advance Payments,
 * Payment Receipts, and PDF Storage in Google Drive.
 */

var InvoiceService = {
  createInvoice: function (user, payload, requestId) {
    var client = Repo.findById('Clients', payload.clientId);
    if (!client) throw new Error('NOT_FOUND: Client not found.');
    var profile = Repo.findOne('ClientProfiles', { clientId: client.id }) || {};
    var items = payload.items || [];
    if (!items.length) throw new Error('VALIDATION_ERROR: At least one invoice line item is required.');

    var subtotal = 0;
    var computedItems = [];
    for (var i = 0; i < items.length; i++) {
      var qty = Math.max(1, Utils.toNumber(items[i].quantity, 1));
      var unitPrice = Math.max(0, Utils.roundMoney(items[i].unitPrice));
      var lineTotal = Utils.roundMoney(qty * unitPrice);
      subtotal = Utils.roundMoney(subtotal + lineTotal);
      computedItems.push({
        description: Utils.cleanString(items[i].description, 300),
        quantity: qty,
        unitPrice: unitPrice,
        lineTotal: lineTotal
      });
    }

    var discountAmount = Math.max(0, Utils.roundMoney(payload.discountAmount));
    var taxable = Math.max(0, Utils.roundMoney(subtotal - discountAmount));
    var taxSetting = Repo.findOne('SystemSettings', { settingKey: 'default_tax_rate' });
    var defaultTax = taxSetting ? Utils.toNumber(taxSetting.settingValue, 18) : 18;
    var taxRate = payload.taxRate !== undefined ? Utils.toNumber(payload.taxRate, defaultTax) : defaultTax;
    var taxAmount = Utils.roundMoney(taxable * (taxRate / 100));
    var totalAmount = Utils.roundMoney(taxable + taxAmount);

    var prefixSetting = Repo.findOne('SystemSettings', { settingKey: 'invoice_prefix' });
    var prefix = (prefixSetting && prefixSetting.settingValue) ? prefixSetting.settingValue : 'VGT-INV';
    var seq = Repo.nextSequence('INVOICE');
    var invoiceNumber = prefix + '-' + Utils.formatSequenceCode('', seq, 4).replace('_', '');

    var invoice = Repo.insert('Invoices', {
      invoiceNumber: invoiceNumber,
      clientId: client.id,
      projectId: payload.projectId || '',
      quotationId: payload.quotationId || '',
      billingName: client.companyName,
      billingAddress: [profile.address, profile.city, profile.state, profile.country].filter(Boolean).join(', '),
      gstNumber: profile.gstNumber || '',
      subtotal: subtotal,
      discountAmount: discountAmount,
      taxRate: taxRate,
      taxAmount: taxAmount,
      totalAmount: totalAmount,
      paidAmount: 0,
      balanceAmount: totalAmount,
      dueDate: payload.dueDate || Utils.addHoursIso(24 * 15),
      paymentTerms: Utils.cleanString(payload.paymentTerms || 'Net 15 Days', 300),
      driveFileId: '',
      status: 'Pending'
    }, user.id);

    for (var j = 0; j < computedItems.length; j++) {
      Repo.insert('InvoiceItems', Object.assign({ invoiceId: invoice.id }, computedItems[j]), user.id);
    }

    // Generate PDF Invoice (Tax Invoice with CGST/SGST or IGST when GST applies, or Bill of Supply)
    try {
      var compGstinRec = Repo.findOne('SystemSettings', { settingKey: 'company_gstin' });
      var compGstin = compGstinRec ? compGstinRec.settingValue : '';
      var isIntraState = String(profile.state || '').toLowerCase() === 'gujarat';
      var taxBreakdown = (taxRate > 0 && (invoice.gstNumber || compGstin))
        ? (isIntraState
            ? 'CGST (' + (taxRate / 2) + '%): \u20B9' + Utils.roundMoney(taxAmount / 2) + ' | SGST (' + (taxRate / 2) + '%): \u20B9' + Utils.roundMoney(taxAmount / 2)
            : 'IGST (' + taxRate + '%): \u20B9' + taxAmount)
        : 'Tax (' + taxRate + '%): \u20B9' + taxAmount;
      var docHeading = (invoice.gstNumber || compGstin || taxRate > 0) ? 'TAX INVOICE' : 'BILL OF SUPPLY';
      var rowsHtml = computedItems.map(function (it) {
        return '<tr><td>' + Utils.escapeHtml(it.description) + '</td><td>' + it.quantity + '</td><td>₹' + it.unitPrice + '</td><td>₹' + it.lineTotal + '</td></tr>';
      }).join('');
      var html = '<html><body style="font-family:Arial,sans-serif;padding:28px;color:#0f172a;background:#fff;">' +
        '<table width="100%" cellpadding="0" cellspacing="0" style="border-bottom:2.5px solid #0f172a;padding-bottom:14px;margin-bottom:18px;"><tr>' +
        '<td width="64" valign="middle"><svg xmlns="http://www.w3.org/2000/svg" width="54" height="54" viewBox="0 0 64 64"><circle cx="32" cy="32" r="30" fill="#0f172a" stroke="#1d4ed8" stroke-width="3"/><text x="32" y="39" text-anchor="middle" font-family="Arial,sans-serif" font-size="22" font-weight="bold" fill="#ffffff">VG</text></svg></td>' +
        '<td valign="middle"><h2 style="margin:0;font-size:20px;color:#0f172a;">' + Config.APP_NAME + ' &mdash; ' + docHeading + ' ' + invoiceNumber + '</h2>' +
        '<div style="font-size:12px;color:#475569;margin-top:3px;">Global Vision. Vertex Precision. | vertexglobaltech.in | +91 96645 23986 | connectvertexglobal2209@gmail.com</div></td>' +
        '</tr></table>' +
        (compGstin ? '<p><strong>Supplier GSTIN:</strong> ' + Utils.escapeHtml(compGstin) + '</p>' : '') +
        '<p><strong>Bill To:</strong> ' + Utils.escapeHtml(invoice.billingName) + ' (' + client.clientCode + ')<br>' +
        Utils.escapeHtml(invoice.billingAddress) + (invoice.gstNumber ? '<br><strong>Client GSTIN:</strong> ' + Utils.escapeHtml(invoice.gstNumber) : '') + '</p>' +
        '<table border="1" cellpadding="8" cellspacing="0" width="100%"><thead><tr><th>Description</th><th>Qty</th><th>Unit Price</th><th>Amount</th></tr></thead><tbody>' +
        rowsHtml + '</tbody></table>' +
        '<p><strong>Subtotal:</strong> ₹' + subtotal + ' | <strong>Discount:</strong> ₹' + discountAmount + ' | <strong>' + taxBreakdown + '</strong></p>' +
        '<h3>Total Due: ₹' + totalAmount + '</h3>' +
        '<p><strong>Due Date:</strong> ' + invoice.dueDate.substring(0, 10) + ' | <strong>Terms:</strong> ' + Utils.escapeHtml(invoice.paymentTerms) + '</p>' +
        '</body></html>';
      var blob = HtmlService.createHtmlOutput(html).getAs('application/pdf');
      var up = DriveService.queueUpload({
        clientId: client.id,
        entityType: 'Invoice',
        entityId: invoice.id,
        categoryFolder: '06_INVOICES',
        fileName: invoiceNumber + '_' + client.clientCode + '.pdf',
        mimeType: 'application/pdf',
        base64Data: Utilities.base64Encode(blob.getBytes())
      }, user.id);
      if (up.document && up.document.driveFileId) {
        invoice = Repo.update('Invoices', invoice.id, { driveFileId: up.document.driveFileId }, user.id);
      }
    } catch (e) {
      Utils.logError('InvoiceService.createInvoice.pdf', e, requestId);
    }

    Security.logActivity(user, 'CREATE_INVOICE', 'Invoice', invoice.id, invoiceNumber + ' (₹' + totalAmount + ')', requestId);
    NotificationService.notifyUser(
      client.userId,
      'INVOICE_GENERATED',
      'New Invoice: ' + invoiceNumber,
      'Invoice ' + invoiceNumber + ' for ₹' + totalAmount + ' has been generated.',
      'Invoice',
      invoice.id,
      'INV_' + invoice.id
    );
    return invoice;
  },

  listInvoices: function (user, filters) {
    var now = Utils.nowIso();
    return Repo.findAll('Invoices', function (inv) {
      if (user.role === Config.ROLES.CLIENT && inv.clientId !== user.clientId) return false;
      if (filters && filters.clientId && inv.clientId !== filters.clientId) return false;
      if (filters && filters.status && inv.status !== filters.status) return false;
      return true;
    }, { sortBy: 'createdAt', sortDir: 'desc' }).map(function (inv) {
      var copy = Object.assign({}, inv);
      if (copy.status !== 'Paid' && copy.status !== 'Refunded' && copy.dueDate && copy.dueDate < now && Utils.toNumber(copy.balanceAmount, 0) > 0) {
        copy.isOverdue = true;
      }
      return copy;
    });
  },

  getInvoiceDetail: function (user, invoiceId) {
    var inv = Repo.findById('Invoices', invoiceId);
    if (!inv) throw new Error('NOT_FOUND: Invoice not found.');
    Security.assertClientAccess(user, inv.clientId);
    var items = Repo.findAll('InvoiceItems', { invoiceId: invoiceId });
    var payments = Repo.findAll('Payments', { invoiceId: invoiceId }, { sortBy: 'createdAt', sortDir: 'desc' });
    return { invoice: inv, items: items, payments: payments };
  },

  sendPaymentReminder: function (user, invoiceId, requestId, isAuto) {
    var inv = Repo.findById('Invoices', invoiceId);
    if (!inv) throw new Error('NOT_FOUND: Invoice not found.');
    if (Utils.toNumber(inv.balanceAmount, 0) <= 0 || inv.status === 'Paid') {
      return { skipped: true, reason: 'Already paid' };
    }
    var client = Repo.findById('Clients', inv.clientId);
    if (!client || !client.userId) return { skipped: true, reason: 'Client user missing' };

    var todayKey = Utils.nowIso().substring(0, 10);
    var dedupeKey = isAuto ? ('PAY_REM_' + inv.id + '_' + todayKey) : '';
    if (dedupeKey) {
      var already = Repo.findOne('Notifications', { userId: client.userId, dedupeKey: dedupeKey });
      if (already) return { skipped: true, reason: 'Already reminded today' };
    }

    var dueStr = String(inv.dueDate || '').substring(0, 10) || 'at your convenience';
    var title = 'Friendly Payment Reminder: ' + inv.invoiceNumber;
    var body = 'Dear ' + client.primaryContactName + ',\n\n' +
      'We hope you and your team at ' + client.companyName + ' are doing wonderfully! ' +
      'This is a gentle, friendly reminder regarding Invoice ' + inv.invoiceNumber +
      ' (Outstanding Balance: \u20B9' + inv.balanceAmount + ', Due Date: ' + dueStr + ').\n\n' +
      'If you have already completed the payment, please ignore this note or share the reference in your portal. ' +
      'Thank you for partnering with Vertex Global Tech — we truly value working with you!';

    NotificationService.notifyUser(
      client.userId,
      'PAYMENT_REMINDER',
      title,
      body,
      'Invoice',
      inv.id,
      dedupeKey
    );
    if (user) {
      Security.logActivity(user, 'SEND_PAYMENT_REMINDER', 'Invoice', inv.id, 'Polite reminder sent for ' + inv.invoiceNumber, requestId);
    }
    return { sent: true, invoiceNumber: inv.invoiceNumber, clientEmail: client.email };
  },

  sendAllPendingReminders: function (user, requestId, isAuto) {
    var pending = Repo.findAll('Invoices', function (inv) {
      return inv.status !== 'Paid' && inv.status !== 'Refunded' && Utils.toNumber(inv.balanceAmount, 0) > 0;
    });
    var sent = 0;
    for (var i = 0; i < pending.length; i++) {
      var res = InvoiceService.sendPaymentReminder(user, pending[i].id, requestId, isAuto);
      if (res && res.sent) sent++;
    }
    return { totalPending: pending.length, sentCount: sent };
  }
};

var PaymentService = {
  recordPayment: function (user, payload, requestId) {
    return Utils.withLock(function () {
      var invoice = Repo.findById('Invoices', payload.invoiceId);
      if (!invoice) throw new Error('NOT_FOUND: Invoice not found.');

      var amount = Utils.roundMoney(payload.amount);
      if (amount <= 0) throw new Error('VALIDATION_ERROR: Payment amount must be greater than zero.');
      var currentBalance = Utils.roundMoney(invoice.balanceAmount);
      if (amount > currentBalance + 0.01) {
        throw new Error('VALIDATION_ERROR: Payment amount (₹' + amount + ') exceeds outstanding balance (₹' + currentBalance + ').');
      }

      var seq = Repo.nextSequence('RECEIPT');
      var receiptNumber = 'VGT-RCP-' + Utils.formatSequenceCode('', seq, 4).replace('_', '');

      var payment = Repo.insert('Payments', {
        receiptNumber: receiptNumber,
        invoiceId: invoice.id,
        clientId: invoice.clientId,
        amount: amount,
        paymentMethod: Utils.cleanString(payload.paymentMethod || 'Bank Transfer', 60),
        transactionRef: Utils.cleanString(payload.transactionRef, 120),
        paymentDate: payload.paymentDate || Utils.nowIso(),
        notes: Utils.cleanString(payload.notes, 500),
        driveFileId: '',
        verifiedServerSide: 'true',
        status: 'Paid'
      }, user.id);

      var newPaid = Utils.roundMoney(Utils.toNumber(invoice.paidAmount, 0) + amount);
      var newBalance = Math.max(0, Utils.roundMoney(Utils.toNumber(invoice.totalAmount, 0) - newPaid));
      var newStatus = newBalance <= 0.01 ? 'Paid' : 'Partially Paid';

      var updatedInvoice = Repo.update('Invoices', invoice.id, {
        paidAmount: newPaid,
        balanceAmount: newBalance,
        status: newStatus
      }, user.id);

      // Generate Payment Receipt + Final Paid Bill PDF in 07_PAYMENT_RECEIPTS & email copy to Client + Admin
      try {
        var client = Repo.findById('Clients', invoice.clientId);
        var html = '<html><body style="font-family:Arial,sans-serif;padding:28px;color:#0f172a;">' +
          '<h2>' + Config.APP_NAME + ' &mdash; PAYMENT RECEIPT &amp; PAID BILL (' + receiptNumber + ')</h2>' +
          '<p><strong>Received From:</strong> ' + Utils.escapeHtml(client ? client.companyName : invoice.billingName) +
          (invoice.gstNumber ? ' | <strong>GSTIN:</strong> ' + Utils.escapeHtml(invoice.gstNumber) : '') + '</p>' +
          '<p><strong>Invoice Number:</strong> ' + Utils.escapeHtml(invoice.invoiceNumber) + ' | <strong>Status:</strong> ' + Utils.escapeHtml(newStatus) + '</p>' +
          '<p><strong>Amount Paid:</strong> \u20B9' + amount + ' | <strong>Total Invoice:</strong> \u20B9' + invoice.totalAmount + '</p>' +
          '<p><strong>Method:</strong> ' + Utils.escapeHtml(payment.paymentMethod) + ' | <strong>Ref / UTR:</strong> ' + Utils.escapeHtml(payment.transactionRef) + '</p>' +
          '<p><strong>Remaining Balance:</strong> \u20B9' + newBalance + '</p>' +
          '</body></html>';
        var blob = HtmlService.createHtmlOutput(html).getAs('application/pdf');
        blob.setName(receiptNumber + '_' + invoice.invoiceNumber + '.pdf');
        var up = DriveService.queueUpload({
          clientId: invoice.clientId,
          entityType: 'Payment',
          entityId: payment.id,
          categoryFolder: '07_PAYMENT_RECEIPTS',
          fileName: receiptNumber + '_' + invoice.invoiceNumber + '.pdf',
          mimeType: 'application/pdf',
          base64Data: Utilities.base64Encode(blob.getBytes())
        }, user.id);
        if (up.document && up.document.driveFileId) {
          payment = Repo.update('Payments', payment.id, { driveFileId: up.document.driveFileId }, user.id);
        }
        if (newStatus === 'Paid') {
          try {
            if (client && client.email && Utils.isValidEmail(client.email)) {
              MailApp.sendEmail({
                to: client.email,
                subject: '[' + Config.APP_NAME + '] Final Paid Bill & Receipt: ' + invoice.invoiceNumber,
                body: 'Dear ' + client.primaryContactName + ',\n\nThank you! Full payment for Invoice ' + invoice.invoiceNumber + ' is received and verified. Please find your official Paid Bill & Receipt (' + receiptNumber + ') attached.\n\nRegards,\n' + Config.APP_NAME,
                attachments: [blob]
              });
            }
            MailApp.sendEmail({
              to: Config.CONTACT_EMAIL,
              subject: '[ADMIN COPY] Paid Bill & Receipt: ' + invoice.invoiceNumber + ' (' + (client ? client.companyName : '') + ')',
              body: 'Admin copy of Paid Bill & Receipt ' + receiptNumber + ' for Invoice ' + invoice.invoiceNumber + ' (Amount: \u20B9' + invoice.totalAmount + ').',
              attachments: [blob]
            });
          } catch (mailErr) {}
        }
      } catch (e) {
        Utils.logError('PaymentService.recordPayment.pdf', e, requestId);
      }

      Security.audit(user, 'PAYMENT_RECORDED', 'Payment', payment.id, { invoiceId: invoice.id, amount: amount }, 'INFO', requestId);
      var clientRec = Repo.findById('Clients', invoice.clientId);
      if (clientRec && clientRec.userId) {
        NotificationService.notifyUser(
          clientRec.userId,
          'PAYMENT_RECEIVED',
          'Payment Receipt: ' + receiptNumber,
          'Payment of ₹' + amount + ' received for ' + invoice.invoiceNumber + '. Remaining balance: ₹' + newBalance + '.',
          'Payment',
          payment.id,
          'PAY_' + payment.id
        );
      }

      return { payment: payment, invoice: updatedInvoice };
    });
  },

  listPayments: function (user, filters) {
    return Repo.findAll('Payments', function (p) {
      if (user.role === Config.ROLES.CLIENT && p.clientId !== user.clientId) return false;
      if (filters && filters.clientId && p.clientId !== filters.clientId) return false;
      if (filters && filters.invoiceId && p.invoiceId !== filters.invoiceId) return false;
      return true;
    }, { sortBy: 'createdAt', sortDir: 'desc' });
  }
};
