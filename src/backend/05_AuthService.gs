/**
 * 05_AuthService.gs
 * User authentication, session lifecycle, and secure password reset.
 */

var AuthService = {
  login: function (email, password, userAgent, requestId) {
    var cleanEmail = Utils.cleanString(email, 160).toLowerCase();
    if (!Utils.isValidEmail(cleanEmail) || !password) {
      throw new Error('VALIDATION_ERROR: Valid email and password are required.');
    }

    Security.checkLoginRateLimit(cleanEmail);

    var user = Repo.findOne('Users', function (u) {
      return String(u.email || '').toLowerCase() === cleanEmail;
    });

    if (!user || !Security.verifyPassword(password, user.passwordSalt, user.passwordHash)) {
      Security.recordFailedLogin(cleanEmail);
      Security.audit(null, 'LOGIN_FAILED', 'User', cleanEmail, { reason: 'Invalid credentials' }, 'WARN', requestId);
      throw new Error('INVALID_CREDENTIALS: Invalid email or password.');
    }

    if (user.status !== 'Active') {
      Security.audit(user, 'LOGIN_BLOCKED', 'User', user.id, { status: user.status }, 'WARN', requestId);
      throw new Error('ACCOUNT_INACTIVE: Account is currently ' + user.status + '.');
    }

    Security.clearLoginAttempts(cleanEmail);
    var session = Security.createSession(user, userAgent);
    Repo.update('Users', user.id, { lastLoginAt: Utils.nowIso() }, user.id);

    Security.audit(user, 'LOGIN_SUCCESS', 'User', user.id, {}, 'INFO', requestId);
    Security.logActivity(user, 'LOGIN', 'User', user.id, user.fullName + ' signed in', requestId);

    var permissions = Security.getRolePermissions(user.role);
    var client = user.clientId ? Repo.findById('Clients', user.clientId) : null;
    var profile = user.clientId ? Repo.findOne('ClientProfiles', { clientId: user.clientId }) : null;

    return {
      token: session.token,
      expiresAt: session.expiresAt,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        clientId: user.clientId || '',
        phone: user.phone || ''
      },
      permissions: permissions,
      client: client,
      clientLogoUrl: profile ? (profile.logoDataUrl || '') : ''
    };
  },

  logout: function (token, requestId) {
    var ctx = Security.validateSession(token);
    Security.revokeSession(token);
    if (ctx && ctx.user) {
      Security.audit(ctx.user, 'LOGOUT', 'User', ctx.user.id, {}, 'INFO', requestId);
    }
    return { loggedOut: true };
  },

  getSessionInfo: function (token) {
    var ctx = Security.validateSession(token);
    if (!ctx) return { authenticated: false };
    var client = ctx.user.clientId ? Repo.findById('Clients', ctx.user.clientId) : null;
    var profile = ctx.user.clientId ? Repo.findOne('ClientProfiles', { clientId: ctx.user.clientId }) : null;
    return {
      authenticated: true,
      user: ctx.user,
      permissions: Security.getRolePermissions(ctx.user.role),
      client: client,
      clientLogoUrl: profile ? (profile.logoDataUrl || '') : ''
    };
  },

  changePassword: function (user, currentPassword, newPassword, requestId) {
    if (!newPassword || String(newPassword).length < 8) {
      throw new Error('VALIDATION_ERROR: New password must be at least 8 characters.');
    }
    var fullUser = Repo.findById('Users', user.id);
    if (!fullUser || !Security.verifyPassword(currentPassword, fullUser.passwordSalt, fullUser.passwordHash)) {
      throw new Error('INVALID_CREDENTIALS: Current password is incorrect.');
    }
    var newSalt = Utils.generateId('SLT');
    var newHash = Security.hashPassword(newPassword, newSalt);
    Repo.update('Users', user.id, { passwordHash: newHash, passwordSalt: newSalt }, user.id);
    Security.revokeAllUserSessions(user.id, user.id);
    Security.audit(user, 'PASSWORD_CHANGED', 'User', user.id, {}, 'INFO', requestId);
    return { changed: true };
  },

  requestPasswordReset: function (email, requestId) {
    var cleanEmail = Utils.cleanString(email, 160).toLowerCase();
    var user = Repo.findOne('Users', function (u) {
      return String(u.email || '').toLowerCase() === cleanEmail;
    });
    if (user && user.status === 'Active') {
      var resetToken = Utils.generateId('RST') + Utils.sha256Hex(Math.random() + ':' + Date.now()).substring(0, 8);
      Repo.update('Users', user.id, {
        resetTokenHash: Utils.sha256Hex(resetToken),
        resetTokenExpiry: Utils.addHoursIso(1)
      }, 'SYSTEM');
      try {
        MailApp.sendEmail({
          to: user.email,
          subject: Config.APP_NAME + ' — Password Reset Code',
          body: 'Hello ' + user.fullName + ',\n\nYour password reset code is: ' + resetToken + '\nThis code expires in 1 hour.\n\nIf you did not request this, please ignore this email.\n\n' + Config.APP_NAME
        });
      } catch (e) {
        Utils.logError('AuthService.requestPasswordReset.mail', e, requestId);
      }
      Security.audit(user, 'PASSWORD_RESET_REQUESTED', 'User', user.id, {}, 'INFO', requestId);
    }
    return { requested: true, message: 'If an active account exists for that email, a reset code has been sent.' };
  },

  resetPassword: function (email, resetToken, newPassword, requestId) {
    var cleanEmail = Utils.cleanString(email, 160).toLowerCase();
    var cleanToken = Utils.cleanString(resetToken, 120);
    if (!newPassword || String(newPassword).length < 8) {
      throw new Error('VALIDATION_ERROR: New password must be at least 8 characters.');
    }
    var user = Repo.findOne('Users', function (u) {
      return String(u.email || '').toLowerCase() === cleanEmail;
    });
    if (!user || !user.resetTokenHash || !user.resetTokenExpiry || String(user.resetTokenExpiry) < Utils.nowIso()) {
      throw new Error('INVALID_TOKEN: Reset code is invalid or expired.');
    }
    if (!Utils.constantTimeEqual(Utils.sha256Hex(cleanToken), user.resetTokenHash)) {
      throw new Error('INVALID_TOKEN: Reset code is invalid or expired.');
    }
    var newSalt = Utils.generateId('SLT');
    var newHash = Security.hashPassword(newPassword, newSalt);
    Repo.update('Users', user.id, {
      passwordHash: newHash,
      passwordSalt: newSalt,
      resetTokenHash: '',
      resetTokenExpiry: ''
    }, user.id);
    Security.revokeAllUserSessions(user.id, user.id);
    Security.audit(user, 'PASSWORD_RESET_COMPLETED', 'User', user.id, {}, 'INFO', requestId);
    return { reset: true };
  }
};
