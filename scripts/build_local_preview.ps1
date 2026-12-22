$ErrorActionPreference = 'Stop'
$root = 'C:\Users\Dhaval\.gemini\antigravity\scratch\vertex-global-tech-gas'
$distDir = Join-Path $root 'dist'
New-Item -ItemType Directory -Force -Path $distDir | Out-Null

$styles = Get-Content -Raw -Encoding UTF8 (Join-Path $root 'src\frontend\Styles.html')
$logoJs = Get-Content -Raw -Encoding UTF8 (Join-Path $root 'src\frontend\LogoJS.html')
$i18nJs = Get-Content -Raw -Encoding UTF8 (Join-Path $root 'src\frontend\I18nJS.html')
$appJs = Get-Content -Raw -Encoding UTF8 (Join-Path $root 'src\frontend\AppJS.html')
$pubJs = Get-Content -Raw -Encoding UTF8 (Join-Path $root 'src\frontend\PublicSiteJS.html')
$simpleJs = Get-Content -Raw -Encoding UTF8 (Join-Path $root 'src\frontend\SimpleModeJS.html')
$cliJs = Get-Content -Raw -Encoding UTF8 (Join-Path $root 'src\frontend\ClientPortalJS.html')
$admJs = Get-Content -Raw -Encoding UTF8 (Join-Path $root 'src\frontend\AdminStaffJS.html')
$indexHtml = Get-Content -Raw -Encoding UTF8 (Join-Path $root 'src\frontend\Index.html')

$backendFiles = Get-ChildItem -Path (Join-Path $root 'src\backend') -Filter '*.gs' | Sort-Object Name
$backendCode = ""
foreach ($f in $backendFiles) {
  $backendCode += "`n// === " + $f.Name + " ===`n" + (Get-Content -Raw -Encoding UTF8 $f.FullName) + "`n"
}

$gasRuntimeAndBridge = @'
<script>
// Local GAS Runtime Simulator + localStorage persistence for standalone browser execution
(function () {
  var LS_KEY = 'vgt_local_gas_db_v1';
  var saved = null;
  try { saved = JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch (e) {}
  var state = saved || { props: { VGT_BOOTSTRAP_ADMIN_PASS: 'AdminPass#2026' }, sheets: {}, seq: 1, files: {}, folders: {} };
  function persist() { try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) {} }

  window.Logger = { log: function (m) { console.log('[GAS]', m); } };
  window.Session = { getEffectiveUser: function () { return { getEmail: function () { return 'connectvertexglobal2209@gmail.com'; } }; } };
  window.MailApp = { sendEmail: function (o) { console.log('[MailApp]', o.to, o.subject); } };
  window.PropertiesService = {
    getScriptProperties: function () {
      return {
        getProperty: function (k) { return state.props.hasOwnProperty(k) ? state.props[k] : null; },
        setProperty: function (k, v) { state.props[k] = String(v); persist(); }
      };
    }
  };
  var memCache = {};
  window.CacheService = {
    getScriptCache: function () {
      return {
        get: function (k) { return memCache.hasOwnProperty(k) ? memCache[k] : null; },
        put: function (k, v) { memCache[k] = String(v); },
        remove: function (k) { delete memCache[k]; }
      };
    }
  };
  window.LockService = {
    getScriptLock: function () { return { tryLock: function () { return true; }, releaseLock: function () {} }; }
  };
  window.Utilities = {
    DigestAlgorithm: { SHA_256: 'SHA_256' },
    Charset: { UTF_8: 'UTF_8' },
    getUuid: function () {
      return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
        var r = Math.random() * 16 | 0, v = c === 'x' ? r : (r & 0x3 | 0x8);
        return v.toString(16);
      });
    },
    computeDigest: function (alg, input) {
      var bytes = typeof input === 'string' ? new TextEncoder().encode(input) : new Uint8Array(input);
      var K = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
        0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
        0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
        0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
        0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
        0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
        0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
        0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
      var H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
      var l = bytes.length * 8;
      var padded = new Uint8Array(((bytes.length + 9 + 63) >> 6) << 6);
      padded.set(bytes); padded[bytes.length] = 0x80;
      var dv = new DataView(padded.buffer);
      dv.setUint32(padded.length - 4, l >>> 0, false);
      var w = new Int32Array(64);
      for (var i = 0; i < padded.length; i += 64) {
        for (var t = 0; t < 16; t++) w[t] = dv.getInt32(i + t * 4, false);
        for (var t = 16; t < 64; t++) {
          var s0 = ((w[t-15]>>>7)|(w[t-15]<<25))^((w[t-15]>>>18)|(w[t-15]<<14))^(w[t-15]>>>3);
          var s1 = ((w[t-2]>>>17)|(w[t-2]<<15))^((w[t-2]>>>19)|(w[t-2]<<13))^(w[t-2]>>>10);
          w[t] = (w[t-16] + s0 + w[t-7] + s1) | 0;
        }
        var a=H[0],b=H[1],c=H[2],d=H[3],e=H[4],f=H[5],g=H[6],h=H[7];
        for (var t = 0; t < 64; t++) {
          var S1 = ((e>>>6)|(e<<26))^((e>>>11)|(e<<21))^((e>>>25)|(e<<7));
          var ch = (e&f)^((~e)&g);
          var temp1 = (h + S1 + ch + K[t] + w[t]) | 0;
          var S0 = ((a>>>2)|(a<<30))^((a>>>13)|(a<<19))^((a>>>22)|(a<<10));
          var maj = (a&b)^(a&c)^(b&c);
          var temp2 = (S0 + maj) | 0;
          h=g; g=f; f=e; e=(d+temp1)|0; d=c; c=b; b=a; a=(temp1+temp2)|0;
        }
        H[0]=(H[0]+a)|0; H[1]=(H[1]+b)|0; H[2]=(H[2]+c)|0; H[3]=(H[3]+d)|0;
        H[4]=(H[4]+e)|0; H[5]=(H[5]+f)|0; H[6]=(H[6]+g)|0; H[7]=(H[7]+h)|0;
      }
      var out = [];
      for (var i = 0; i < 8; i++) out.push((H[i]>>>24)&0xff,(H[i]>>>16)&0xff,(H[i]>>>8)&0xff,H[i]&0xff);
      return out;
    },
    base64Encode: function (bytes) {
      var bin = '';
      for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i] & 0xff);
      return btoa(bin);
    },
    base64Decode: function (b64) {
      var bin = atob(b64);
      var out = [];
      for (var i = 0; i < bin.length; i++) out.push(bin.charCodeAt(i));
      return out;
    },
    newBlob: function (data, mime, name) {
      var bytes = typeof data === 'string' ? Array.from(new TextEncoder().encode(data)) : data;
      return {
        _bytes: bytes, _mime: mime, _name: name || 'file',
        getBytes: function () { return this._bytes; },
        setName: function (n) { this._name = n; },
        getAs: function () { return this; }
      };
    }
  };
  function buildRealPdfBytes(htmlStr) {
    var txt = String(htmlStr || '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|h1|h2|h3|h4|div|tr|li)>/gi, '\n')
      .replace(/<li[^>]*>/gi, ' - ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&bull;/g, '-')
      .replace(/&mdash;/g, '-').replace(/&ldquo;|&rdquo;/g, '"').replace(/&rsquo;/g, "'")
      .replace(/\u20B9/g, 'INR ');
    var rawLines = txt.split(/\r?\n/);
    var lines = [];
    for (var i = 0; i < rawLines.length; i++) {
      var l = rawLines[i].replace(/[^\x20-\x7E]/g, ' ').replace(/\s+/g, ' ').trim();
      if (!l) continue;
      while (l.length > 88) {
        lines.push(l.substring(0, 88));
        l = l.substring(88);
      }
      if (l) lines.push(l);
    }
    if (!lines.length) lines.push('Vertex Global Tech Document');

    var pages = [];
    for (var p = 0; p < lines.length; p += 46) {
      pages.push(lines.slice(p, p + 46));
    }

    var objs = [];
    var addObj = function (body) { objs.push(body); return objs.length; };
    var catalogId = addObj(''); // placeholder 1
    var pagesId = addObj('');   // placeholder 2
    var fontId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
    var pageIds = [];

    for (var pg = 0; pg < pages.length; pg++) {
      var stream = 'BT\n/F1 10 Tf\n48 760 Td\n14 TL\n';
      var pgLines = pages[pg];
      for (var k = 0; k < pgLines.length; k++) {
        var esc = pgLines[k].replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
        stream += '(' + esc + ') Tj\nT*\n';
      }
      stream += 'ET';
      var contentId = addObj('<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream');
      var pageId = addObj('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ' + fontId + ' 0 R >> >> /Contents ' + contentId + ' 0 R >>');
      pageIds.push(pageId + ' 0 R');
    }
    objs[catalogId - 1] = '<< /Type /Catalog /Pages 2 0 R >>';
    objs[pagesId - 1] = '<< /Type /Pages /Kids [' + pageIds.join(' ') + '] /Count ' + pageIds.length + ' >>';

    var pdf = '%PDF-1.4\n';
    var offsets = [0];
    for (var o = 0; o < objs.length; o++) {
      offsets.push(pdf.length);
      pdf += (o + 1) + ' 0 obj\n' + objs[o] + '\nendobj\n';
    }
    var xrefPos = pdf.length;
    pdf += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n';
    for (var x = 1; x < offsets.length; x++) {
      var offStr = String(offsets[x]);
      while (offStr.length < 10) offStr = '0' + offStr;
      pdf += offStr + ' 00000 n \n';
    }
    pdf += 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xrefPos + '\n%%EOF';
    return Array.from(new TextEncoder().encode(pdf));
  }
  window.HtmlService = {
    XFrameOptionsMode: { DEFAULT: 'DEFAULT' },
    createHtmlOutput: function (html) {
      return {
        getAs: function (m) {
          var bytes = m === 'application/pdf' ? buildRealPdfBytes(html) : html;
          return Utilities.newBlob(bytes, m, 'doc.pdf');
        }
      };
    }
  };
  function makeFolder(id, name) {
    return {
      getId: function () { return id; },
      createFolder: function (subName) {
        var sid = 'DRV_FLD_' + (state.seq++);
        state.folders[sid] = { id: sid, name: subName };
        persist();
        return makeFolder(sid, subName);
      },
      createFile: function (blob) {
        var fid = 'DRV_FILE_' + (state.seq++);
        state.files[fid] = { id: fid, size: blob.getBytes().length, b64: Utilities.base64Encode(blob.getBytes()), mime: blob._mime, name: blob._name };
        persist();
        return makeFile(fid);
      }
    };
  }
  function makeFile(fid) {
    var rec = state.files[fid];
    return {
      getId: function () { return fid; },
      getSize: function () { return rec.size; },
      getBlob: function () { return Utilities.newBlob(Utilities.base64Decode(rec.b64), rec.mime, rec.name); }
    };
  }
  window.DriveApp = {
    createFolder: function (name) {
      var id = 'DRV_FLD_' + (state.seq++);
      state.folders[id] = { id: id, name: name };
      persist();
      return makeFolder(id, name);
    },
    getFolderById: function (id) {
      if (!state.folders[id]) throw new Error('Folder not found: ' + id);
      return makeFolder(id, state.folders[id].name);
    },
    getFileById: function (id) {
      if (!state.files[id]) throw new Error('File not found: ' + id);
      return makeFile(id);
    }
  };
  function makeSheet(name) {
    if (!state.sheets[name]) state.sheets[name] = [];
    var rows = state.sheets[name];
    return {
      getName: function () { return name; },
      setFrozenRows: function () {},
      getLastRow: function () { return rows.length; },
      getLastColumn: function () { return rows.length ? rows[0].length : 0; },
      appendRow: function (arr) { rows.push(arr.slice()); persist(); },
      deleteRow: function (r1) { rows.splice(r1 - 1, 1); persist(); },
      getRange: function (r, c, nr, nc) {
        return {
          getValues: function () {
            var out = [];
            for (var i = 0; i < nr; i++) out.push((rows[r - 1 + i] || []).slice(c - 1, c - 1 + nc));
            return out;
          },
          setValues: function (vals) {
            for (var i = 0; i < vals.length; i++) {
              var idx = r - 1 + i;
              while (rows.length <= idx) rows.push([]);
              for (var j = 0; j < vals[i].length; j++) rows[idx][c - 1 + j] = vals[i][j];
            }
            persist();
          }
        };
      }
    };
  }
  var ssObj = {
    getId: function () { return 'LOCAL_SS_1'; },
    getSheets: function () { return Object.keys(state.sheets).map(makeSheet); },
    getSheetByName: function (n) { return state.sheets[n] ? makeSheet(n) : null; },
    insertSheet: function (n) { return makeSheet(n); }
  };
  window.SpreadsheetApp = {
    getActiveSpreadsheet: function () { return ssObj; },
    openById: function () { return ssObj; },
    create: function () { return ssObj; }
  };
})();
</script>
'@

$bridgeHook = "<script>window.VGT_LOCAL_BRIDGE = function(action, payload, token) { return apiCall(action, payload, token); };</script>"

$bundled = $indexHtml
$bundled = $bundled.Replace("<?!= include('frontend/Styles'); ?>", $styles)
$bundled = $bundled.Replace("<?!= include('frontend/LogoJS'); ?>", $logoJs)
$bundled = $bundled.Replace("<?!= include('frontend/I18nJS'); ?>", $i18nJs)
$bundled = $bundled.Replace("<?!= include('frontend/AppJS'); ?>", $gasRuntimeAndBridge + "`n<script>`n" + $backendCode + "`n</script>`n" + $bridgeHook + "`n" + $appJs)
$bundled = $bundled.Replace("<?!= include('frontend/PublicSiteJS'); ?>", $pubJs)
$bundled = $bundled.Replace("<?!= include('frontend/SimpleModeJS'); ?>", $simpleJs)
$bundled = $bundled.Replace("<?!= include('frontend/ClientPortalJS'); ?>", $cliJs)
$bundled = $bundled.Replace("<?!= include('frontend/AdminStaffJS'); ?>", $admJs)

$outPath = Join-Path $distDir 'index.html'
Set-Content -Path $outPath -Value $bundled -Encoding UTF8
Write-Host "Built standalone runnable app at: $outPath"

$ogAsset = Join-Path $root 'src\assets\og-share.jpg'
if (Test-Path $ogAsset) {
  Copy-Item -Path $ogAsset -Destination (Join-Path $distDir 'og-share.jpg') -Force
  Write-Host "Copied OG share image to: $(Join-Path $distDir 'og-share.jpg')"
}

# Also build single-file GAS Index.html (no local mock, uses real google.script.run)
$gasDistDir = Join-Path $distDir 'gas'
New-Item -ItemType Directory -Force -Path $gasDistDir | Out-Null
$gasIndex = $indexHtml
$gasIndex = $gasIndex.Replace("<?!= include('frontend/Styles'); ?>", $styles)
$gasIndex = $gasIndex.Replace("<?!= include('frontend/LogoJS'); ?>", $logoJs)
$gasIndex = $gasIndex.Replace("<?!= include('frontend/I18nJS'); ?>", $i18nJs)
$gasIndex = $gasIndex.Replace("<?!= include('frontend/AppJS'); ?>", $appJs)
$gasIndex = $gasIndex.Replace("<?!= include('frontend/PublicSiteJS'); ?>", $pubJs)
$gasIndex = $gasIndex.Replace("<?!= include('frontend/SimpleModeJS'); ?>", $simpleJs)
$gasIndex = $gasIndex.Replace("<?!= include('frontend/ClientPortalJS'); ?>", $cliJs)
$gasIndex = $gasIndex.Replace("<?!= include('frontend/AdminStaffJS'); ?>", $admJs)
$gasOutPath = Join-Path $gasDistDir 'Index.html'
Set-Content -Path $gasOutPath -Value $gasIndex -Encoding UTF8
Write-Host "Built single-file GAS Index.html at: $gasOutPath"
