/**
 * 04_DriveService.gs
 * Google Drive Document Management, Folder Hierarchy, and Outbox Upload Pipeline.
 * Implements Pending -> Processing -> Uploaded -> Verified with exponential backoff retries.
 */

var DriveService = {
  _getOrCreateFolder: function (folderKey, folderName, parentFolderId, clientId, actorId) {
    var existing = Repo.findOne('DriveFolders', { folderKey: folderKey });
    if (existing && existing.driveFolderId) {
      try {
        DriveApp.getFolderById(existing.driveFolderId);
        return existing.driveFolderId;
      } catch (e) {
        // Folder missing or inaccessible; recreate
      }
    }

    var folder;
    if (parentFolderId) {
      var parent = DriveApp.getFolderById(parentFolderId);
      folder = parent.createFolder(folderName);
    } else {
      var sharedDriveSetting = Repo.findOne('SystemSettings', { settingKey: 'shared_drive_id' });
      var sharedDriveId = sharedDriveSetting ? sharedDriveSetting.settingValue : '';
      if (sharedDriveId) {
        var sdParent = DriveApp.getFolderById(sharedDriveId);
        folder = sdParent.createFolder(folderName);
      } else {
        folder = DriveApp.createFolder(folderName);
      }
    }

    var driveId = folder.getId();
    if (existing) {
      Repo.update('DriveFolders', existing.id, { driveFolderId: driveId, status: 'Active' }, actorId || 'SYSTEM');
    } else {
      Repo.insert('DriveFolders', {
        folderKey: folderKey,
        clientId: clientId || '',
        folderName: folderName,
        parentFolderId: parentFolderId || '',
        driveFolderId: driveId,
        status: 'Active'
      }, actorId || 'SYSTEM');
    }
    return driveId;
  },

  ensureRootStructure: function (actorId) {
    var rootSetting = Repo.findOne('SystemSettings', { settingKey: 'drive_root_folder_name' });
    var rootName = (rootSetting && rootSetting.settingValue) ? rootSetting.settingValue : Config.DRIVE_ROOT_NAME;
    var rootId = DriveService._getOrCreateFolder('ROOT', rootName, '', '', actorId);

    var folders = { ROOT: rootId };
    for (var i = 0; i < Config.DRIVE_TOP_FOLDERS.length; i++) {
      var name = Config.DRIVE_TOP_FOLDERS[i];
      folders[name] = DriveService._getOrCreateFolder(name, name, rootId, '', actorId);
    }
    return folders;
  },

  ensureClientFolders: function (clientCode, clientId, actorId) {
    var top = DriveService.ensureRootStructure(actorId);
    var clientsRootId = top['01_CLIENTS'];
    var clientRootKey = 'CLIENT_' + clientId;
    var clientRootId = DriveService._getOrCreateFolder(clientRootKey, clientCode, clientsRootId, clientId, actorId);

    var map = { ROOT: clientRootId };
    for (var i = 0; i < Config.DRIVE_CLIENT_SUBFOLDERS.length; i++) {
      var sub = Config.DRIVE_CLIENT_SUBFOLDERS[i];
      var key = clientRootKey + ':' + sub;
      map[sub] = DriveService._getOrCreateFolder(key, sub, clientRootId, clientId, actorId);
    }
    return map;
  },

  validateFileInput: function (fileName, mimeType, bytes) {
    if (!fileName) throw new Error('VALIDATION_ERROR: File name is required.');
    if (!mimeType || Config.ALLOWED_MIME_TYPES.indexOf(mimeType) === -1) {
      throw new Error('VALIDATION_ERROR: File type not permitted (' + mimeType + ').');
    }
    if (!bytes || bytes.length === 0) {
      throw new Error('VALIDATION_ERROR: File payload is empty.');
    }
    if (bytes.length > Config.MAX_UPLOAD_BYTES) {
      throw new Error('VALIDATION_ERROR: File exceeds maximum size of ' + Math.round(Config.MAX_UPLOAD_BYTES / (1024 * 1024)) + ' MB.');
    }
  },

  queueUpload: function (params, actorId) {
    var fileName = Utils.cleanString(params.fileName, 180);
    var mimeType = Utils.cleanString(params.mimeType, 120);
    var base64Data = params.base64Data || '';
    if (base64Data.indexOf('base64,') !== -1) {
      base64Data = base64Data.split('base64,')[1];
    }
    var bytes = Utilities.base64Decode(base64Data);
    DriveService.validateFileInput(fileName, mimeType, bytes);

    var checksum = Utils.sha256BytesHex(bytes);

    // Idempotent duplicate check for same entity + checksum
    var existingDoc = Repo.findOne('Documents', function (d) {
      return d.clientId === (params.clientId || '') &&
        d.entityType === (params.entityType || '') &&
        d.entityId === (params.entityId || '') &&
        d.checksumSha256 === checksum &&
        d.uploadStatus === 'Verified';
    });
    if (existingDoc) {
      return { document: existingDoc, deduplicated: true };
    }

    var doc = Repo.insert('Documents', {
      clientId: params.clientId || '',
      entityType: params.entityType || 'General',
      entityId: params.entityId || '',
      categoryFolder: params.categoryFolder || '10_OTHER_DOCUMENTS',
      fileName: fileName,
      mimeType: mimeType,
      fileSize: bytes.length,
      checksumSha256: checksum,
      driveFileId: '',
      driveFolderId: '',
      versionNumber: params.versionNumber || 1,
      uploadStatus: 'Pending',
      isPrivate: params.isPrivate === 'false' ? 'false' : 'true'
    }, actorId);

    var job = Repo.insert('UploadJobs', {
      documentId: doc.id,
      clientId: params.clientId || '',
      targetFolderKey: params.categoryFolder || '10_OTHER_DOCUMENTS',
      fileName: fileName,
      mimeType: mimeType,
      base64Payload: base64Data,
      checksumSha256: checksum,
      retryCount: 0,
      nextRetryAt: Utils.nowIso(),
      lastError: '',
      driveFileId: '',
      status: 'Pending'
    }, actorId);

    // Attempt immediate upload; if Drive fails transiently, job remains in queue for retry
    var processed = DriveService.processUploadJob(job.id);
    var updatedDoc = Repo.findById('Documents', doc.id);
    return { document: updatedDoc, job: processed, deduplicated: false };
  },

  processUploadJob: function (jobId) {
    var job = Repo.findById('UploadJobs', jobId);
    if (!job) throw new Error('NOT_FOUND: Upload job not found.');
    if (job.status === 'Verified') return job;

    Repo.update('UploadJobs', job.id, { status: 'Processing' }, 'SYSTEM');
    Repo.update('Documents', job.documentId, { uploadStatus: 'Processing' }, 'SYSTEM');

    try {
      var targetFolderId = '';
      if (job.clientId) {
        var client = Repo.findById('Clients', job.clientId);
        var clientFolders = DriveService.ensureClientFolders(client ? client.clientCode : job.clientId, job.clientId, 'SYSTEM');
        targetFolderId = clientFolders[job.targetFolderKey] || clientFolders['10_OTHER_DOCUMENTS'];
      } else {
        var topFolders = DriveService.ensureRootStructure('SYSTEM');
        targetFolderId = topFolders[job.targetFolderKey] || topFolders['02_COMPANY_DOCUMENTS'];
      }

      var bytes = Utilities.base64Decode(job.base64Payload);
      var blob = Utilities.newBlob(bytes, job.mimeType, job.fileName);
      var folder = DriveApp.getFolderById(targetFolderId);
      var file = folder.createFile(blob);
      var driveFileId = file.getId();

      Repo.update('UploadJobs', job.id, { status: 'Uploaded', driveFileId: driveFileId }, 'SYSTEM');

      // Verify uploaded file exists and matches expected size
      var verifiedFile = DriveApp.getFileById(driveFileId);
      if (!verifiedFile || verifiedFile.getSize() !== bytes.length) {
        throw new Error('VERIFICATION_FAILED: Uploaded file size mismatch.');
      }

      // Clear temporary payload only after verification succeeds
      var doneJob = Repo.update('UploadJobs', job.id, {
        status: 'Verified',
        driveFileId: driveFileId,
        base64Payload: '',
        lastError: ''
      }, 'SYSTEM');

      Repo.update('Documents', job.documentId, {
        driveFileId: driveFileId,
        driveFolderId: targetFolderId,
        uploadStatus: 'Verified'
      }, 'SYSTEM');

      return doneJob;
    } catch (err) {
      var retries = Utils.toNumber(job.retryCount, 0) + 1;
      var maxRetries = Config.MAX_UPLOAD_RETRIES;
      var nextStatus = retries >= maxRetries ? 'Failed' : 'Retry Scheduled';
      var backoffMinutes = Math.pow(2, retries);
      var errMsg = err && err.message ? err.message : String(err);

      var failedJob = Repo.update('UploadJobs', job.id, {
        status: nextStatus,
        retryCount: retries,
        nextRetryAt: Utils.addMinutesIso(backoffMinutes),
        lastError: errMsg
      }, 'SYSTEM');

      Repo.update('Documents', job.documentId, {
        uploadStatus: nextStatus
      }, 'SYSTEM');

      Utils.logError('DriveService.processUploadJob', err, job.id);
      return failedJob;
    }
  },

  processPendingUploadJobs: function () {
    var now = Utils.nowIso();
    var jobs = Repo.findAll('UploadJobs', function (j) {
      return j.status === 'Pending' || (j.status === 'Retry Scheduled' && j.nextRetryAt <= now);
    });
    var results = { processed: 0, verified: 0, failed: 0 };
    for (var i = 0; i < jobs.length; i++) {
      var res = DriveService.processUploadJob(jobs[i].id);
      results.processed++;
      if (res.status === 'Verified') results.verified++;
      else results.failed++;
    }
    return results;
  },

  retryUploadJob: function (jobId, user) {
    var job = Repo.findById('UploadJobs', jobId);
    if (!job) throw new Error('NOT_FOUND: Upload job not found.');
    if (!job.base64Payload && job.status !== 'Verified') {
      throw new Error('CANNOT_RETRY: Temporary payload no longer available.');
    }
    Repo.update('UploadJobs', jobId, { retryCount: 0, status: 'Pending' }, user.id);
    return DriveService.processUploadJob(jobId);
  },

  getAuthorizedFileContent: function (documentId, user) {
    var doc = Repo.findById('Documents', documentId);
    if (!doc) throw new Error('NOT_FOUND: Document not found.');
    if (doc.clientId) {
      Security.assertClientAccess(user, doc.clientId);
    } else if (!Security.isStaff(user)) {
      throw new Error('FORBIDDEN: Access denied.');
    }
    if (!doc.driveFileId || doc.uploadStatus !== 'Verified') {
      throw new Error('UNAVAILABLE: Document is not yet verified in Google Drive (status: ' + doc.uploadStatus + ').');
    }
    var file = DriveApp.getFileById(doc.driveFileId);
    var blob = file.getBlob();
    return {
      fileName: doc.fileName,
      mimeType: doc.mimeType,
      base64Data: Utilities.base64Encode(blob.getBytes())
    };
  },

  testConnection: function (user) {
    try {
      var folders = DriveService.ensureRootStructure(user.id);
      var accountEmail = '';
      try {
        accountEmail = Session.getEffectiveUser().getEmail();
      } catch (e) {
        accountEmail = Config.CONTACT_EMAIL;
      }
      var failedJobs = Repo.findAll('UploadJobs', function (j) {
        return j.status === 'Failed' || j.status === 'Retry Scheduled';
      });
      return {
        connected: true,
        account: accountEmail,
        rootFolderId: folders.ROOT,
        topFoldersCount: Object.keys(folders).length - 1,
        pendingOrFailedCount: failedJobs.length,
        checkedAt: Utils.nowIso()
      };
    } catch (err) {
      return {
        connected: false,
        error: err && err.message ? err.message : String(err),
        checkedAt: Utils.nowIso()
      };
    }
  }
};
