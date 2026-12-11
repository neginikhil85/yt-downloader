function escapeHtml(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function buildPortalCss() {
    return `
        :root {
            --bg-base: #0c0d0e;
            --surface-card: rgba(255, 255, 255, 0.035);
            --surface-hover: rgba(255, 255, 255, 0.065);
            --border-glass: rgba(255, 255, 255, 0.11);
            --pill-bg: rgba(255, 255, 255, 0.08);
            --pill-hover: rgba(255, 255, 255, 0.15);
            --cta-bg: #f1f1f1;
            --cta-hover: #ffffff;
            --cta-text: #0f0f11;
            --brand-red: #ff0000;
            --text-primary: #f4f4f5;
            --text-secondary: #a1a1aa;
            --text-muted: #71717a;
            --font-sans: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "Segoe UI", Roboto, sans-serif;
            --font-mono: ui-monospace, "SFMono-Regular", Menlo, Monaco, monospace;
        }
        * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; margin: 0; padding: 0; font-family: var(--font-sans); }
        body {
            background: var(--bg-base);
            color: var(--text-primary);
            min-height: 100vh;
            display: flex;
            flex-direction: column;
            align-items: center;
            padding: 28px 20px 48px;
            -webkit-font-smoothing: antialiased;
        }
        .ds-app-wrap { width: 100%; max-width: 780px; display: flex; flex-direction: column; gap: 20px; }
        .ds-topbar {
            display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap;
            padding-bottom: 14px; border-bottom: 1px solid rgba(255, 255, 255, 0.07);
        }
        .ds-title { font-size: 20px; font-weight: 700; letter-spacing: -0.02em; color: var(--text-primary); }
        .ds-subtitle { font-size: 12.5px; color: var(--text-muted); margin-top: 2px; }
        .ds-device-pill {
            font-size: 12px; font-weight: 500; color: var(--text-secondary);
            background: rgba(255, 255, 255, 0.05); border: 1px solid var(--border-glass);
            padding: 6px 12px; border-radius: 9999px;
        }
        .ds-workspace { display: flex; flex-direction: column; gap: 16px; }
        .ds-card {
            background: var(--surface-card); border: 1px solid var(--border-glass);
            border-radius: 16px; padding: 20px; display: flex; flex-direction: column; gap: 14px;
        }
        .ds-file-row { display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap; }
        .ds-file-meta-row { display: flex; align-items: center; gap: 12px; min-width: 0; flex: 1; }
        .ds-file-icon {
            width: 42px; height: 42px; border-radius: 11px; background: rgba(255, 255, 255, 0.06);
            border: 1px solid var(--border-glass); display: flex; align-items: center; justify-content: center;
            color: var(--text-primary); flex-shrink: 0;
        }
        .ds-file-meta-text { min-width: 0; flex: 1; }
        .ds-file-meta-name {
            font-size: 14.5px; font-weight: 600; color: var(--text-primary);
            white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
        }
        .ds-file-meta-size { font-size: 12px; color: var(--text-secondary); margin-top: 2px; }
        .ds-btn-primary {
            height: 40px; padding: 0 20px; border-radius: 9999px; border: none;
            background: var(--cta-bg); color: var(--cta-text); text-decoration: none;
            font-size: 13px; font-weight: 600; cursor: pointer;
            display: inline-flex; align-items: center; justify-content: center; gap: 8px;
            transition: background-color 0.15s ease, transform 0.15s ease;
        }
        .ds-btn-primary:hover { background: var(--cta-hover); transform: translateY(-1px); }
        .ds-btn-primary:active { transform: scale(0.98); }
        .ds-btn-pill {
            height: 38px; padding: 0 18px; border-radius: 9999px;
            background: var(--pill-bg); border: 1px solid var(--border-glass); color: var(--text-primary);
            font-size: 13px; font-weight: 600; cursor: pointer;
            display: inline-flex; align-items: center; justify-content: center; gap: 8px;
            transition: background-color 0.15s ease, border-color 0.15s ease;
        }
        .ds-btn-pill:hover { background: var(--pill-hover); border-color: rgba(255, 255, 255, 0.22); }
        .ds-drop-zone {
            background: rgba(255, 255, 255, 0.02); border: 1.5px dashed rgba(255, 255, 255, 0.14);
            border-radius: 14px; padding: 30px 20px; display: flex; flex-direction: column;
            align-items: center; justify-content: center; text-align: center; gap: 10px; cursor: pointer;
            transition: border-color 0.18s ease, background-color 0.18s ease;
        }
        .ds-drop-zone:hover, .ds-drop-zone.drag-over {
            border-color: rgba(255, 255, 255, 0.34); background: rgba(255, 255, 255, 0.05);
        }
        .ds-drop-icon-wrap {
            width: 46px; height: 46px; border-radius: 50%; background: rgba(255, 255, 255, 0.07);
            border: 1px solid var(--border-glass); display: flex; align-items: center; justify-content: center;
            color: var(--text-primary); margin-bottom: 2px;
        }
        .ds-drop-text h3 { font-size: 15.5px; font-weight: 700; color: var(--text-primary); margin-bottom: 4px; }
        .ds-drop-text p { font-size: 12.5px; color: var(--text-secondary); margin-bottom: 6px; }
        .ds-pin-label { font-size: 13px; font-weight: 600; color: var(--text-primary); }
        .ds-pin-input-row { display: flex; gap: 10px; width: 100%; }
        .ds-pin-quick-input {
            flex: 1; height: 40px; background: rgba(255, 255, 255, 0.05); border: 1px solid var(--border-glass);
            border-radius: 9999px; padding: 0 16px; font-size: 13.5px; font-variant-numeric: tabular-nums;
            color: var(--text-primary); letter-spacing: 0.06em; outline: none; transition: border-color 0.15s ease;
        }
        .ds-pin-quick-input::placeholder { letter-spacing: normal; color: var(--text-muted); }
        .ds-pin-quick-input:focus { border-color: rgba(255, 255, 255, 0.34); }
        .ds-btn-receive:hover { background: var(--brand-red); border-color: var(--brand-red); color: #ffffff; }
        .ds-progress-box {
            display: none; flex-direction: column; gap: 8px; padding: 14px;
            background: rgba(255, 255, 255, 0.03); border: 1px solid var(--border-glass); border-radius: 12px;
        }
        .ds-progress-track { width: 100%; height: 6px; background: rgba(255, 255, 255, 0.09); border-radius: 6px; overflow: hidden; }
        .ds-progress-fill {
            width: 0%; height: 100%; background: linear-gradient(90deg, var(--brand-red), #ff4d4d);
            transition: width 0.15s ease-out;
        }
        .ds-progress-labels { display: flex; justify-content: space-between; font-size: 12px; color: var(--text-secondary); }
        .ds-success-banner {
            display: none; background: rgba(16, 185, 129, 0.12); border: 1px solid rgba(16, 185, 129, 0.28);
            color: #4ade80; font-size: 12.5px; font-weight: 500; padding: 11px 14px; border-radius: 10px; text-align: center;
        }
        @media (max-width: 600px) {
            body { padding: 16px 14px 36px; }
            .ds-file-row { flex-direction: column; align-items: stretch; }
            .ds-btn-primary { width: 100%; }
            .ds-pin-input-row { flex-direction: column; gap: 10px; }
            .ds-pin-quick-input {
                flex: none;
                width: 100%;
                height: 44px;
                min-height: 44px;
                font-size: 16px;
            }
            .ds-btn-receive { width: 100%; height: 42px; }
        }
    `;
}

function buildActiveFileSection({ fileName, fileSize, deviceName, code, items }) {
    const fileItems = Array.isArray(items) && items.length > 0
        ? items
        : [{ index: 0, name: fileName, formattedSize: fileSize }];

    if (fileItems.length === 1) {
        const single = fileItems[0];
        const label = single.formattedSize ? `Download File (${escapeHtml(single.formattedSize)})` : 'Download File';
        return `
        <section class="ds-card">
            <div class="ds-file-row">
                <div class="ds-file-meta-row">
                    <div class="ds-file-icon" aria-hidden="true">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"></path><polyline points="13 2 13 9 20 9"></polyline></svg>
                    </div>
                    <div class="ds-file-meta-text">
                        <div class="ds-file-meta-name">${escapeHtml(single.name)}</div>
                        <div class="ds-file-meta-size">${escapeHtml(single.formattedSize || '')}${single.formattedSize ? ' • ' : ''}Ready from ${escapeHtml(deviceName)}</div>
                    </div>
                </div>
                <a href="/api/p2p/download?code=${encodeURIComponent(code)}&index=0" class="ds-btn-primary" download="${escapeHtml(single.name)}">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><line x1="12" y1="5" x2="12" y2="19"></line><polyline points="19 12 12 19 5 12"></polyline></svg>
                    <span>${label}</span>
                </a>
            </div>
        </section>
        `;
    }

    const rowsHtml = fileItems.map((item, idx) => {
        const itemIdx = typeof item.index === 'number' ? item.index : idx;
        return `
            <div class="ds-file-row" style="padding: 8px 0; border-top: 1px solid rgba(255,255,255,0.06);">
                <div class="ds-file-meta-row">
                    <div class="ds-file-meta-text">
                        <div class="ds-file-meta-name">${escapeHtml(item.name)}</div>
                        <div class="ds-file-meta-size">${escapeHtml(item.formattedSize || '')}</div>
                    </div>
                </div>
                <a href="/api/p2p/download?code=${encodeURIComponent(code)}&index=${itemIdx}" class="ds-btn-pill mobile-batch-dl" download="${escapeHtml(item.name)}">Download</a>
            </div>
        `;
    }).join('');

    return `
        <section class="ds-card">
            <div class="ds-file-row">
                <div class="ds-file-meta-row">
                    <div class="ds-file-icon" aria-hidden="true">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"></path><polyline points="13 2 13 9 20 9"></polyline></svg>
                    </div>
                    <div class="ds-file-meta-text">
                        <div class="ds-file-meta-name">${fileItems.length} Files Ready (${escapeHtml(fileSize)})</div>
                        <div class="ds-file-meta-size">Shared from ${escapeHtml(deviceName)}</div>
                    </div>
                </div>
                <button type="button" class="ds-btn-primary" onclick="downloadAllBatchFiles()">Download All (${fileItems.length})</button>
            </div>
            <div style="display:flex; flex-direction:column; margin-top:4px;">${rowsHtml}</div>
        </section>
    `;
}

function renderMobilePortalHtml({ deviceName, activeSend, pin }) {
    const hasFile = !!(activeSend && activeSend.file);
    const fileName = hasFile ? (activeSend.file.name || 'File') : '';
    const fileSize = hasFile ? (activeSend.file.formattedSize || '') : '';
    const items = hasFile ? activeSend.file.items : null;
    const code = activeSend ? activeSend.code : pin;

    const uploadBtnClass = hasFile ? 'ds-btn-pill' : 'ds-btn-primary';

    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
    <title>Direct Share</title>
    <style>${buildPortalCss()}</style>
</head>
<body>
    <div class="ds-app-wrap">
        <header class="ds-topbar">
            <div>
                <h1 class="ds-title">Direct Share</h1>
                <p class="ds-subtitle">Send or receive files over local Wi-Fi</p>
            </div>
            <div class="ds-device-pill">${escapeHtml(deviceName)}</div>
        </header>

        <main class="ds-workspace">
            ${hasFile ? buildActiveFileSection({ fileName, fileSize, deviceName, code, items }) : ''}

            <section class="ds-card">
                <div class="ds-drop-zone" id="mobile-dropzone" onclick="document.getElementById('mobile-file-input').click();">
                    <div class="ds-drop-icon-wrap" aria-hidden="true">
                        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="17 8 12 3 7 8"></polyline><line x1="12" y1="3" x2="12" y2="15"></line></svg>
                    </div>
                    <div class="ds-drop-text">
                        <h3>Send Photos or Files to ${escapeHtml(deviceName)}</h3>
                        <p>Choose one or multiple files directly over Wi-Fi</p>
                    </div>
                    <button type="button" class="${uploadBtnClass}">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>
                        <span>Choose Files</span>
                    </button>
                    <input type="file" id="mobile-file-input" multiple style="display: none;" onchange="handleMobileUpload(event)" />
                </div>

                <div class="ds-progress-box" id="upload-progress-wrap">
                    <div class="ds-progress-labels">
                        <span id="upload-filename">Uploading...</span>
                        <span id="upload-percent">0%</span>
                    </div>
                    <div class="ds-progress-track">
                        <div class="ds-progress-fill" id="upload-progress-bar"></div>
                    </div>
                </div>

                <div class="ds-success-banner" id="upload-success-box">✓ File received and saved to computer</div>
            </section>

            <section class="ds-card">
                <label class="ds-pin-label" for="mobile-pin-input">Receive with 6-Digit PIN</label>
                <div class="ds-pin-input-row">
                    <input type="text" class="ds-pin-quick-input" id="mobile-pin-input" placeholder="Enter 6-digit PIN..." maxlength="6" autocomplete="off" />
                    <button type="button" class="ds-btn-pill ds-btn-receive" onclick="handlePinDownload()">Receive File</button>
                </div>
            </section>
        </main>
    </div>

    <script>
        const dropzoneEl = document.getElementById('mobile-dropzone');
        if (dropzoneEl) {
            dropzoneEl.addEventListener('dragover', (e) => { e.preventDefault(); dropzoneEl.classList.add('drag-over'); });
            dropzoneEl.addEventListener('dragleave', () => dropzoneEl.classList.remove('drag-over'));
            dropzoneEl.addEventListener('drop', (e) => {
                e.preventDefault();
                dropzoneEl.classList.remove('drag-over');
                if (e.dataTransfer?.files?.length) uploadFileQueue(Array.from(e.dataTransfer.files));
            });
        }

        function handleMobileUpload(event) {
            const files = event.target.files;
            if (!files || files.length === 0) return;
            uploadFileQueue(Array.from(files), () => { event.target.value = ''; });
        }

        function uploadSingleFile(file, labelPrefix) {
            return new Promise((resolve, reject) => {
                const progressBar = document.getElementById('upload-progress-bar');
                const filenameEl = document.getElementById('upload-filename');
                const percentEl = document.getElementById('upload-percent');

                filenameEl.textContent = labelPrefix + file.name;
                progressBar.style.width = '0%';
                percentEl.textContent = '0%';

                const xhr = new XMLHttpRequest();
                xhr.open('POST', '/api/p2p/upload?name=' + encodeURIComponent(file.name), true);
                xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name));
                xhr.setRequestHeader('X-File-Size', file.size);

                xhr.upload.onprogress = (e) => {
                    if (e.lengthComputable) {
                        const percent = Math.round((e.loaded / e.total) * 100);
                        progressBar.style.width = percent + '%';
                        percentEl.textContent = percent + '%';
                    }
                };
                xhr.onload = () => {
                    if (xhr.status === 200) resolve();
                    else reject(new Error(xhr.responseText || 'Upload failed'));
                };
                xhr.onerror = () => reject(new Error('Connection error while sending file'));
                xhr.send(file);
            });
        }

        async function uploadFileQueue(fileList, onReset) {
            const progressWrap = document.getElementById('upload-progress-wrap');
            const successBox = document.getElementById('upload-success-box');

            dropzoneEl.style.display = 'none';
            successBox.style.display = 'none';
            progressWrap.style.display = 'flex';

            try {
                for (let i = 0; i < fileList.length; i++) {
                    const prefix = fileList.length > 1 ? '[' + (i + 1) + '/' + fileList.length + '] ' : '';
                    await uploadSingleFile(fileList[i], prefix);
                }
                progressWrap.style.display = 'none';
                successBox.textContent = fileList.length > 1
                    ? '✓ ' + fileList.length + ' files received and saved to computer'
                    : '✓ File received and saved to computer';
                successBox.style.display = 'block';
                setTimeout(() => { dropzoneEl.style.display = 'flex'; if (onReset) onReset(); }, 4000);
            } catch (err) {
                progressWrap.style.display = 'none';
                dropzoneEl.style.display = 'flex';
                if (onReset) onReset();
                alert('Upload failed: ' + err.message);
            }
        }

        function downloadAllBatchFiles() {
            const links = Array.from(document.querySelectorAll('.mobile-batch-dl'));
            links.forEach((link, idx) => {
                setTimeout(() => { link.click(); }, idx * 450);
            });
        }

        function handlePinDownload() {
            const pinInput = document.getElementById('mobile-pin-input');
            const pin = (pinInput.value || '').trim();
            if (pin.length !== 6) {
                alert('Please enter a valid 6-digit PIN');
                return;
            }
            window.location.href = '/api/p2p/download?code=' + encodeURIComponent(pin);
        }

        document.getElementById('mobile-pin-input')?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') handlePinDownload();
        });

        setInterval(async () => {
            try {
                const res = await fetch('/api/p2p/info');
                if (res.ok) {
                    const data = await res.json();
                    if (data.activeSend && !document.querySelector('.ds-file-meta-row')) location.reload();
                }
            } catch (e) {}
        }, 3000);
    </script>
</body>
</html>`;
}

module.exports = { renderMobilePortalHtml };
