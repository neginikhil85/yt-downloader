// ==========================================================================
// YT Studio Pro / Bruno — Universal Standalone Packager
// ==========================================================================

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execSync } = require('child_process');
const { ensurePlatformBinaries, downloadFile, extractZip } = require('./setup-binaries');

const rootDir = path.join(__dirname, '..');
const releaseDir = path.join(rootDir, 'release');
const electronDist = path.join(rootDir, 'node_modules', 'electron', 'dist');

// Read electron version dynamically
let electronVersion = '34.0.0';
try {
    const electronPkg = require(path.join(rootDir, 'node_modules', 'electron', 'package.json'));
    electronVersion = electronPkg.version || electronVersion;
} catch (e) {}

const processName = process.env.PROCESS_NAME || 'bruno';
const appName = process.env.APP_NAME || 'bruno';

const isHostMac = process.platform === 'darwin';
const isHostWin = process.platform === 'win32';
const isHostLinux = process.platform === 'linux';

function cleanReleaseDirectory() {
    if (fs.existsSync(releaseDir)) {
        const items = fs.readdirSync(releaseDir);
        items.forEach(item => {
            const itemPath = path.join(releaseDir, item);
            if (
                item.endsWith('.zip') ||
                item.endsWith('.dmg') ||
                item.endsWith('.blockmap') ||
                item.endsWith('.yml') ||
                item.startsWith('.icon') ||
                item.includes('temp-') ||
                item.includes('extract-')
            ) {
                try {
                    fs.rmSync(itemPath, { recursive: true, force: true });
                } catch (e) {}
            }
        });
    } else {
        fs.mkdirSync(releaseDir, { recursive: true });
    }
}

function copyBundle(src, dest) {
    if (!fs.existsSync(src)) return;
    if (process.platform === 'darwin') {
        try {
            execSync(`/usr/bin/ditto "${src}" "${dest}"`, { stdio: 'ignore' });
            return;
        } catch (e) {
            try {
                execSync(`cp -R -P "${src}" "${dest}"`, { stdio: 'ignore' });
                return;
            } catch (e2) {}
        }
    }
    fs.cpSync(src, dest, { recursive: true, force: true, verbatimSymlinks: true });
}

function copyRecursive(src, dest) {
    if (!fs.existsSync(src)) return;
    fs.cpSync(src, dest, { recursive: true, force: true, verbatimSymlinks: true });
}

function updateInfoPlist(plistPath, updates) {
    if (!fs.existsSync(plistPath)) return;
    let content = fs.readFileSync(plistPath, 'utf8');
    for (const [key, value] of Object.entries(updates)) {
        const regex = new RegExp(`(<key>${key}</key>\\s*<string>)[^<]*(</string>)`, 'g');
        if (regex.test(content)) {
            content = content.replace(regex, `$1${value}$2`);
        } else {
            const closeIdx = content.lastIndexOf('</dict>');
            if (closeIdx !== -1) {
                content = content.slice(0, closeIdx) + `\t<key>${key}</key>\n\t<string>${value}</string>\n` + content.slice(closeIdx);
            }
        }
    }
    fs.writeFileSync(plistPath, content, 'utf8');
}

const filesToCopy = ['package.json', 'main.js', 'preload.js', 'src', 'renderer', 'assets'];
const binSrc = path.join(rootDir, 'bin');

/**
 * Copies production dependencies (and their full transitive tree) into app/node_modules
 */
function bundleProdDependencies(targetAppDir) {
    const targetNodeModules = path.join(targetAppDir, 'node_modules');
    fs.mkdirSync(targetNodeModules, { recursive: true });

    const roots = new Set(['qrcode', 'dijkstrajs', 'pngjs']);
    try {
        const pkg = require(path.join(rootDir, 'package.json'));
        if (pkg.dependencies) {
            Object.keys(pkg.dependencies).forEach((d) => roots.add(d));
        }
    } catch (e) {}

    // Walk every dependency's own package.json -> dependencies so transitive
    // packages (@ghostery/adblocker, tldts-experimental, remusao/*, etc.) are
    // never left behind in the standalone bundle.
    const resolved = new Set();
    const queue = Array.from(roots);

    while (queue.length > 0) {
        const dep = queue.shift();
        if (!dep || resolved.has(dep)) continue;
        resolved.add(dep);

        const depPkgPath = path.join(rootDir, 'node_modules', dep, 'package.json');
        if (!fs.existsSync(depPkgPath)) continue;

        try {
            const depPkg = JSON.parse(fs.readFileSync(depPkgPath, 'utf8'));
            const subDeps = {
                ...(depPkg.dependencies || {}),
                ...(depPkg.optionalDependencies || {})
            };
            for (const sub of Object.keys(subDeps)) {
                if (!resolved.has(sub)) queue.push(sub);
            }
        } catch (e) {}
    }

    resolved.forEach((dep) => {
        const srcPath = path.join(rootDir, 'node_modules', dep);
        const destPath = path.join(targetNodeModules, dep);
        if (fs.existsSync(srcPath)) {
            fs.mkdirSync(path.dirname(destPath), { recursive: true });
            copyRecursive(srcPath, destPath);
        }
    });
}

function populateAppResources(resourcesDir) {
    const appDir = path.join(resourcesDir, 'app');
    fs.mkdirSync(appDir, { recursive: true });

    const defaultAppAsar = path.join(resourcesDir, 'default_app.asar');
    if (fs.existsSync(defaultAppAsar)) {
        try { fs.rmSync(defaultAppAsar, { force: true }); } catch (e) {}
    }

    filesToCopy.forEach((item) => {
        const srcPath = path.join(rootDir, item);
        if (fs.existsSync(srcPath)) {
            copyRecursive(srcPath, path.join(appDir, item));
        }
    });

    bundleProdDependencies(appDir);

    if (fs.existsSync(binSrc)) {
        copyRecursive(binSrc, path.join(resourcesDir, 'bin'));
    }
}

function createZip(sourceDir, destZipPath) {
    try {
        if (fs.existsSync(destZipPath)) {
            fs.rmSync(destZipPath, { force: true });
        }
        if (process.platform === 'win32') {
            execSync(`powershell -NoProfile -Command "Compress-Archive -Path '${sourceDir}\\*' -DestinationPath '${destZipPath}' -Force"`, { stdio: 'ignore' });
        } else {
            const baseDir = path.dirname(sourceDir);
            const folderName = path.basename(sourceDir);
            execSync(`cd "${baseDir}" && zip -r -q "${destZipPath}" "${folderName}"`, { stdio: 'ignore' });
        }
        return fs.existsSync(destZipPath);
    } catch (e) {
        return false;
    }
}

/**
 * Ensures Electron runtime zip exists (in local cache or downloaded from GitHub releases)
 */
async function resolveElectronRuntime(platform, arch = 'x64', spinner = null) {
    if (platform === process.platform && fs.existsSync(electronDist)) {
        return { isDistFolder: true, path: electronDist };
    }

    const cacheDirs = [
        path.join(rootDir, '.cache', 'electron'),
        path.join(os.homedir(), '.cache', 'electron'),
        path.join(os.homedir(), 'Library', 'Caches', 'electron'),
        path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'electron', 'Cache')
    ];

    const zipNamePattern = `electron-v${electronVersion}-${platform}-${arch}.zip`;
    const fallbackZipPattern = `electron-v${electronVersion}-${platform}`;

    for (const cDir of cacheDirs) {
        if (fs.existsSync(cDir)) {
            const files = fs.readdirSync(cDir);
            const foundZip = files.find(f => f === zipNamePattern || (f.startsWith(fallbackZipPattern) && f.endsWith('.zip')));
            if (foundZip) {
                return { isDistFolder: false, zipPath: path.join(cDir, foundZip) };
            }
        }
    }

    const projectCache = path.join(rootDir, '.cache', 'electron');
    fs.mkdirSync(projectCache, { recursive: true });
    const targetZipPath = path.join(projectCache, zipNamePattern);

    if (spinner) {
        spinner.message(`Downloading Electron v${electronVersion} for ${platform}-${arch}...`);
    }

    const downloadUrl = `https://github.com/electron/electron/releases/download/v${electronVersion}/electron-v${electronVersion}-${platform}-${arch}.zip`;
    try {
        await downloadFile(downloadUrl, targetZipPath);
        return { isDistFolder: false, zipPath: targetZipPath };
    } catch (err) {
        return null;
    }
}

// ==========================================================================
// 1. macOS Standalone Packaging
// ==========================================================================
async function packageMac(spinner = null) {
    if (spinner) spinner.message('Setting up macOS binaries...');
    await ensurePlatformBinaries('darwin');

    const macOutputDir = path.join(releaseDir, 'mac');
    if (fs.existsSync(macOutputDir)) {
        try { fs.rmSync(macOutputDir, { recursive: true, force: true }); } catch (e) {}
    }
    fs.mkdirSync(macOutputDir, { recursive: true });

    const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
    if (spinner) spinner.message(`Resolving macOS Electron runtime (${arch})...`);
    const runtime = await resolveElectronRuntime('darwin', arch, spinner);

    if (!runtime) {
        throw new Error('macOS Electron runtime could not be resolved.');
    }

    if (spinner) spinner.message('Configuring macOS application bundle...');
    const destApp = path.join(macOutputDir, `${appName}.app`);

    if (runtime.isDistFolder) {
        const distItems = fs.readdirSync(runtime.path);
        const appFolder = distItems.find(item => item.endsWith('.app')) || 'Electron.app';
        copyBundle(path.join(runtime.path, appFolder), destApp);
    } else {
        const tempExtract = path.join(releaseDir, 'temp-mac');
        fs.mkdirSync(tempExtract, { recursive: true });
        extractZip(runtime.zipPath, tempExtract);
        const extractedItems = fs.readdirSync(tempExtract);
        const appFolder = extractedItems.find(item => item.endsWith('.app')) || 'Electron.app';
        copyBundle(path.join(tempExtract, appFolder), destApp);
        try { fs.rmSync(tempExtract, { recursive: true, force: true }); } catch (e) {}
    }

    // Rename main executable in Contents/MacOS
    const macOsDir = path.join(destApp, 'Contents', 'MacOS');
    if (fs.existsSync(macOsDir)) {
        const exeFiles = fs.readdirSync(macOsDir);
        const mainExeName = exeFiles[0] || 'Electron';
        const oldExe = path.join(macOsDir, mainExeName);
        const newExe = path.join(macOsDir, processName);
        if (fs.existsSync(oldExe)) {
            if (oldExe !== newExe) fs.renameSync(oldExe, newExe);
            try { fs.chmodSync(newExe, 0o755); } catch (e) {}
        }
    }

    // Update main Info.plist
    const mainPlist = path.join(destApp, 'Contents', 'Info.plist');
    updateInfoPlist(mainPlist, {
        CFBundleExecutable: processName,
        CFBundleDisplayName: appName,
        CFBundleName: processName,
        CFBundleIdentifier: `com.${processName}.${appName}`,
        CFBundleIconFile: 'icon.icns',
        NSLocalNetworkUsageDescription: `${appName} uses the local network to discover nearby devices and transfer files directly over Wi-Fi.`
    });

    // Rename and update Helper apps in Contents/Frameworks
    const frameworksDir = path.join(destApp, 'Contents', 'Frameworks');
    if (fs.existsSync(frameworksDir)) {
        const fwItems = fs.readdirSync(frameworksDir);
        fwItems.forEach(item => {
            if (item.endsWith('.app')) {
                const oldHelperPath = path.join(frameworksDir, item);
                const suffixMatch = item.match(/\((.*?)\)/);
                const helperSuffix = suffixMatch ? ` (${suffixMatch[1]})` : '';
                const newHelperName = `${processName} Helper${helperSuffix}`;
                const newHelperApp = `${newHelperName}.app`;
                const newHelperPath = path.join(frameworksDir, newHelperApp);

                const helperMacOsDir = path.join(oldHelperPath, 'Contents', 'MacOS');
                if (fs.existsSync(helperMacOsDir)) {
                    const helperExes = fs.readdirSync(helperMacOsDir);
                    if (helperExes.length > 0) {
                        const oldHelperExe = path.join(helperMacOsDir, helperExes[0]);
                        const newHelperExe = path.join(helperMacOsDir, newHelperName);
                        if (oldHelperExe !== newHelperExe) fs.renameSync(oldHelperExe, newHelperExe);
                        try { fs.chmodSync(newHelperExe, 0o755); } catch (e) {}
                    }
                }

                const helperPlist = path.join(oldHelperPath, 'Contents', 'Info.plist');
                updateInfoPlist(helperPlist, {
                    CFBundleExecutable: newHelperName,
                    CFBundleName: newHelperName,
                    CFBundleDisplayName: newHelperName,
                    CFBundleIdentifier: `com.${processName}.helper.${newHelperName.replace(/[^a-zA-Z0-9]/g, '')}`
                });

                if (oldHelperPath !== newHelperPath) fs.renameSync(oldHelperPath, newHelperPath);
            }
        });
    }

    const resourcesDir = path.join(destApp, 'Contents', 'Resources');
    fs.mkdirSync(resourcesDir, { recursive: true });

    // Copy icons
    const icnsSource = path.join(rootDir, 'assets', 'icon.icns');
    if (fs.existsSync(icnsSource)) {
        fs.copyFileSync(icnsSource, path.join(resourcesDir, 'icon.icns'));
        fs.copyFileSync(icnsSource, path.join(resourcesDir, 'electron.icns'));
    }

    if (spinner) spinner.message('Bundling app resources & dependencies...');
    populateAppResources(resourcesDir);

    // Apply ad-hoc codesign and clear quarantine if packaging on macOS
    if (isHostMac) {
        try {
            const resourcesBinDir = path.join(resourcesDir, 'bin');
            if (fs.existsSync(resourcesBinDir)) {
                execSync(`chmod -R 755 "${resourcesBinDir}"`, { stdio: 'ignore' });
            }
            execSync(`xattr -cr "${destApp}"`, { stdio: 'ignore' });
            execSync(`codesign --force --deep --sign - "${destApp}"`, { stdio: 'ignore' });
        } catch (e) {}
    }

    return destApp;
}

// ==========================================================================
// 2. Windows Standalone Packaging
// ==========================================================================
async function packageWindows(spinner = null) {
    if (spinner) spinner.message('Setting up Windows binaries...');
    await ensurePlatformBinaries('win32');

    const winOutputDir = path.join(releaseDir, 'windows');
    const tempWinDir = path.join(releaseDir, 'temp-windows');
    if (fs.existsSync(winOutputDir)) {
        try { fs.rmSync(winOutputDir, { recursive: true, force: true }); } catch (e) {}
    }
    if (fs.existsSync(tempWinDir)) {
        try { fs.rmSync(tempWinDir, { recursive: true, force: true }); } catch (e) {}
    }
    fs.mkdirSync(winOutputDir, { recursive: true });
    fs.mkdirSync(tempWinDir, { recursive: true });

    if (spinner) spinner.message('Resolving Windows Electron runtime (win32-x64)...');
    const runtime = await resolveElectronRuntime('win32', 'x64', spinner);
    if (!runtime) {
        throw new Error('Windows Electron runtime could not be resolved.');
    }

    if (spinner) spinner.message('Extracting Windows runtime & staging files...');
    if (runtime.isDistFolder) {
        copyRecursive(runtime.path, tempWinDir);
    } else {
        extractZip(runtime.zipPath, tempWinDir);
    }

    // Rename electron.exe to bruno_core.exe
    const oldWinExe = path.join(tempWinDir, 'electron.exe');
    const coreWinExe = path.join(tempWinDir, `${processName}.exe`);
    if (fs.existsSync(oldWinExe)) {
        fs.renameSync(oldWinExe, coreWinExe);
    }

    const winResources = path.join(tempWinDir, 'resources');
    fs.mkdirSync(winResources, { recursive: true });

    if (spinner) spinner.message('Bundling Windows app resources & dependencies...');
    populateAppResources(winResources);

    const cscCandidates = [
        'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe',
        'C:\\Windows\\Microsoft.NET\\Framework\\v4.0.30319\\csc.exe'
    ];
    const cscPath = cscCandidates.find(p => fs.existsSync(p));

    const singleExePath = path.join(winOutputDir, `${processName}.exe`);

    if (process.platform === 'win32' && cscPath) {
        if (spinner) spinner.message('Compressing payload into single standalone executable...');
        const payloadZip = path.join(releaseDir, 'temp_payload.zip');
        const launcherCs = path.join(releaseDir, 'temp_Launcher.cs');

        if (fs.existsSync(payloadZip)) fs.unlinkSync(payloadZip);

        // Find 7za if available for ultra-fast compression, otherwise use PowerShell
        const sevenZipCandidates = [
            path.join(rootDir, 'node_modules', '7zip-bin', 'win', 'x64', '7za.exe'),
            path.join(rootDir, 'node_modules', '7zip-bin', 'win', 'ia32', '7za.exe')
        ];
        const sevenZipExe = sevenZipCandidates.find(p => fs.existsSync(p));

        if (sevenZipExe) {
            execSync(`"${sevenZipExe}" a -tzip -mx=3 "${payloadZip}" "${tempWinDir}\\*"`, { stdio: 'ignore' });
        } else {
            execSync(`powershell -NoProfile -Command "Compress-Archive -Path '${tempWinDir}\\*' -DestinationPath '${payloadZip}' -Force"`, { stdio: 'ignore' });
        }

        let pkgVersion = '2.0.0';
        try {
            pkgVersion = require(path.join(rootDir, 'package.json')).version || pkgVersion;
        } catch (e) {}
        const buildStamp = `${pkgVersion}.${Date.now()}`;

        const csCode = `
using System;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Diagnostics;
using System.Windows.Forms;

namespace BrunoApp
{
    static class Program
    {
        [STAThread]
        static void Main(string[] args)
        {
            try
            {
                string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
                string appDir = Path.Combine(localAppData, "BrunoApp");
                string versionFile = Path.Combine(appDir, ".version");
                string targetExe = Path.Combine(appDir, "${processName}.exe");
                string currentVersion = "${buildStamp}";

                bool needsExtract = !File.Exists(targetExe) || !File.Exists(versionFile);
                if (!needsExtract)
                {
                    try
                    {
                        string existingVer = File.ReadAllText(versionFile).Trim();
                        if (existingVer != currentVersion) needsExtract = true;
                    }
                    catch { needsExtract = true; }
                }

                if (needsExtract)
                {
                    // Wait briefly so any exiting instance releases file locks
                    try
                    {
                        foreach (var p in Process.GetProcessesByName("${processName}"))
                        {
                            if (p.Id != Process.GetCurrentProcess().Id)
                            {
                                try { p.Kill(); p.WaitForExit(3000); } catch { }
                            }
                        }
                    }
                    catch { }

                    if (Directory.Exists(appDir))
                    {
                        try { Directory.Delete(appDir, true); } catch { }
                    }
                    Directory.CreateDirectory(appDir);

                    Assembly asm = Assembly.GetExecutingAssembly();
                    using (Stream stream = asm.GetManifestResourceStream("payload.zip"))
                    {
                        if (stream != null)
                        {
                            using (ZipArchive archive = new ZipArchive(stream))
                            {
                                foreach (ZipArchiveEntry entry in archive.Entries)
                                {
                                    string fullPath = Path.GetFullPath(Path.Combine(appDir, entry.FullName));
                                    if (!fullPath.StartsWith(Path.GetFullPath(appDir), StringComparison.OrdinalIgnoreCase))
                                        continue;

                                    if (string.IsNullOrEmpty(entry.Name))
                                    {
                                        Directory.CreateDirectory(fullPath);
                                        continue;
                                    }

                                    string parentDir = Path.GetDirectoryName(fullPath);
                                    if (!string.IsNullOrEmpty(parentDir))
                                        Directory.CreateDirectory(parentDir);

                                    entry.ExtractToFile(fullPath, true);
                                }
                            }
                        }
                        else
                        {
                            throw new Exception("Embedded application payload not found.");
                        }
                    }

                    try { File.WriteAllText(versionFile, currentVersion); } catch { }
                }

                if (File.Exists(targetExe))
                {
                    ProcessStartInfo psi = new ProcessStartInfo();
                    psi.FileName = targetExe;
                    psi.Arguments = string.Join(" ", args);
                    psi.WorkingDirectory = appDir;
                    psi.UseShellExecute = false;
                    Process.Start(psi);
                }
                else
                {
                    throw new FileNotFoundException("Application core executable not found at: " + targetExe);
                }
            }
            catch (Exception ex)
            {
                MessageBox.Show("Failed to launch ${appName}: " + ex.Message, "${appName} Error", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }
    }
}
`;
        fs.writeFileSync(launcherCs, csCode, 'utf8');

        const icoPath = path.join(rootDir, 'assets', 'icon.ico');
        const iconFlag = fs.existsSync(icoPath) ? `/win32icon:"${icoPath}"` : '';

        const compileCmd = `"${cscPath}" /target:winexe /optimize+ /platform:x64 /r:System.IO.Compression.FileSystem.dll /r:System.IO.Compression.dll /r:System.Windows.Forms.dll /resource:"${payloadZip}",payload.zip ${iconFlag} /out:"${singleExePath}" "${launcherCs}"`;
        execSync(compileCmd, { stdio: 'ignore' });

        // Clean up temporary staging files
        try { fs.unlinkSync(payloadZip); } catch (e) {}
        try { fs.unlinkSync(launcherCs); } catch (e) {}
        try { fs.rmSync(tempWinDir, { recursive: true, force: true }); } catch (e) {}
    } else {
        // Fallback: copy raw folder if compiling single exe is not supported on host OS
        copyRecursive(tempWinDir, winOutputDir);
        // const corePath = path.join(winOutputDir, `${processName}.exe`);
        // if (fs.existsSync(corePath)) {
        //     fs.renameSync(corePath, singleExePath);
        // }
        try { fs.rmSync(tempWinDir, { recursive: true, force: true }); } catch (e) {}
    }

    return singleExePath;
}

// ==========================================================================
// 3. Linux Standalone Packaging
// ==========================================================================
async function packageLinux(spinner = null) {
    if (spinner) spinner.message('Setting up Linux binaries...');
    await ensurePlatformBinaries('linux');

    const linuxOutputDir = path.join(releaseDir, 'linux');
    if (fs.existsSync(linuxOutputDir)) {
        try { fs.rmSync(linuxOutputDir, { recursive: true, force: true }); } catch (e) {}
    }
    fs.mkdirSync(linuxOutputDir, { recursive: true });

    if (spinner) spinner.message('Resolving Linux Electron runtime (linux-x64)...');
    const runtime = await resolveElectronRuntime('linux', 'x64', spinner);
    if (!runtime) {
        throw new Error('Linux Electron runtime could not be resolved.');
    }

    if (spinner) spinner.message('Extracting Linux runtime & configuring executable...');
    if (runtime.isDistFolder) {
        copyRecursive(runtime.path, linuxOutputDir);
    } else {
        extractZip(runtime.zipPath, linuxOutputDir);
    }

    const oldLinuxExe = path.join(linuxOutputDir, 'electron');
    const newLinuxExe = path.join(linuxOutputDir, processName);
    if (fs.existsSync(oldLinuxExe)) {
        fs.renameSync(oldLinuxExe, newLinuxExe);
        try { fs.chmodSync(newLinuxExe, 0o755); } catch (e) {}
    }

    const linuxResources = path.join(linuxOutputDir, 'resources');
    fs.mkdirSync(linuxResources, { recursive: true });

    if (spinner) spinner.message('Bundling Linux app resources & dependencies...');
    populateAppResources(linuxResources);

    return path.join(linuxOutputDir, processName);
}

// ==========================================================================
// Interactive CLI
// ==========================================================================
async function runCLI() {
    const clack = await import('@clack/prompts');
    const args = process.argv.slice(2);

    const hasAll = args.includes('--all');
    const hasWin = args.includes('--win') || args.includes('--windows');
    const hasMac = args.includes('--mac') || args.includes('--darwin');
    const hasLinux = args.includes('--linux');
    const hasCurrent = args.includes('--current') || args.includes('--host');

    cleanReleaseDirectory();

    let selectedPlatforms = [];

    if (hasAll) {
        selectedPlatforms = ['darwin', 'win32', 'linux'];
    } else if (hasWin || hasMac || hasLinux || hasCurrent) {
        if (hasMac) selectedPlatforms.push('darwin');
        if (hasWin) selectedPlatforms.push('win32');
        if (hasLinux) selectedPlatforms.push('linux');
        if (hasCurrent) selectedPlatforms.push(process.platform);
        selectedPlatforms = Array.from(new Set(selectedPlatforms));
    } else if (process.stdin.isTTY) {
        clack.intro('YT Studio Pro / Bruno — Standalone Packager');

        const choice = await clack.multiselect({
            message: 'Select target platform(s) to package:',
            options: [
                {
                    value: 'darwin',
                    label: 'macOS Standalone',
                    hint: isHostMac ? 'Current Host (bruno.app)' : 'bruno.app'
                },
                {
                    value: 'win32',
                    label: 'Windows Standalone',
                    hint: isHostWin ? 'Current Host (bruno.exe)' : 'bruno.exe'
                },
                {
                    value: 'linux',
                    label: 'Linux Standalone',
                    hint: isHostLinux ? 'Current Host (bruno)' : 'bruno'
                }
            ],
            initialValues: [process.platform],
            required: true
        });

        if (clack.isCancel(choice)) {
            clack.cancel('Packaging cancelled.');
            process.exit(0);
        }

        selectedPlatforms = choice;
    } else {
        selectedPlatforms = [process.platform];
    }

    const s = clack.spinner();
    const results = [];

    for (const platform of selectedPlatforms) {
        if (platform === 'darwin') {
            s.start('Building macOS Standalone...');
            try {
                const outPath = await packageMac(s);
                s.stop('macOS Standalone ready: release/mac/bruno.app');
                results.push({ label: 'macOS App', path: 'release/mac/bruno.app' });
            } catch (err) {
                s.stop('Failed to build macOS Standalone: ' + err.message);
            }
        } else if (platform === 'win32') {
            s.start('Building Windows Standalone...');
            try {
                const outPath = await packageWindows(s);
                s.stop('Windows Standalone ready: release/windows/bruno.exe');
                results.push({ label: 'Windows App', path: 'release/windows/bruno.exe' });
            } catch (err) {
                s.stop('Failed to build Windows Standalone: ' + err.message);
            }
        } else if (platform === 'linux') {
            s.start('Building Linux Standalone...');
            try {
                const outPath = await packageLinux(s);
                s.stop('Linux Standalone ready: release/linux/bruno');
                results.push({ label: 'Linux App', path: 'release/linux/bruno' });
            } catch (err) {
                s.stop('Failed to build Linux Standalone: ' + err.message);
            }
        }
    }

    if (results.length > 0) {
        const noteSummary = results.map(r => `• ${r.label}: ${r.path}`).join('\n');
        clack.note(noteSummary, 'Release Artifacts');
        clack.outro('Packaging finished successfully.');
    } else {
        clack.outro('No packages were generated.');
    }
}

if (require.main === module) {
    runCLI().catch(err => {
        console.error('[ERROR] Build failed:', err.message);
        process.exit(1);
    });
}
