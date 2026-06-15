const folderInput = document.getElementById('folderInput');
const folderBtnText = document.getElementById('folderBtnText');
const folderStatus = document.getElementById('folderStatus');
const btnClearCache = document.getElementById('btnClearCache');
const darkenSlider = document.getElementById('darkenSlider');
const darkenValue = document.getElementById('darkenValue');
const whiteThreshold = document.getElementById('whiteThreshold');
const thresholdValue = document.getElementById('thresholdValue');
const darkThreshold = document.getElementById('darkThreshold');
const darkThresholdValue = document.getElementById('darkThresholdValue');
const kClusters = document.getElementById('kClusters');
const kClustersValue = document.getElementById('kClustersValue');
const loadingSection = document.getElementById('loadingSection');
const loadingDetail = document.getElementById('loadingDetail');
const productsGrid = document.getElementById('productsGrid');
const hiddenCanvas = document.getElementById('hiddenCanvas');
const ctx = hiddenCanvas.getContext('2d', { willReadFrequently: true });
const btnDownloadAll = document.getElementById('btnDownloadAll');
const darkDetectionPanel = document.getElementById('darkDetectionPanel');
const darkPanelCount = document.getElementById('darkPanelCount');
const darkPanelList = document.getElementById('darkPanelList');

const statsPanel = document.getElementById('statsPanel');
const statFolders = document.getElementById('statFolders');
const statTotal = document.getElementById('statTotal');
const statPlaceholders = document.getElementById('statPlaceholders');
const statNoBg = document.getElementById('statNoBg');
const statValid = document.getElementById('statValid');

const modalOverlay = document.getElementById('modalOverlay');
const modalClose = document.getElementById('modalClose');
const modalImage = document.getElementById('modalImage');
const modalResolution = document.getElementById('modalResolution');
const modalProductName = document.getElementById('modalProductName');
const modalFilename = document.getElementById('modalFilename');
const modalVividSwatch = document.getElementById('modalVividSwatch');
const modalVividHex = document.getElementById('modalVividHex');
const modalBgNormal = document.getElementById('modalBgNormal');
const modalBgDark = document.getElementById('modalBgDark');
const btnDownloadNormal = document.getElementById('btnDownloadNormal');
const btnDownloadDark = document.getElementById('btnDownloadDark');

let allProductData = [];
let currentBgNormal = null;
let currentBgDark = null;

const WHITE_BG_THRESHOLD = 240;
const PATCH_SIZE = 10;
const PHASH_THRESHOLD = 8;
const PLACEHOLDER_REFS = [
    'icono-bit-and-byte.png',
    'place-holder-ct.jpg'
];
let placeholderHashes = []; // BigInt dHash64 de cada referencia
let lastStats = { folders: 0, total: 0, placeholders: 0, noBg: 0, valid: 0 };

// dHash 8x8 (64 bits) - algoritmo de deteccion-placeholder
function computeDHash64(img) {
    const hashSize = 8;
    const w = hashSize + 1;
    const h = hashSize;
    hiddenCanvas.width = w;
    hiddenCanvas.height = h;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;

    // Convertir a escala de grises
    const gray = new Array(h);
    for (let y = 0; y < h; y++) {
        const row = new Array(w);
        for (let x = 0; x < w; x++) {
            const i = (y * w + x) * 4;
            row[x] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        }
        gray[y] = row;
    }

    // Comparar pixel[i] con pixel[i+1] en cada fila
    // Si pixel[i+1] > pixel[i] -> bit 1
    let hash = 0n;
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < hashSize; x++) {
            hash = (hash << 1n) | (gray[y][x + 1] > gray[y][x] ? 1n : 0n);
        }
    }
    return hash;
}

function hammingDistance64(a, b) {
    let x = a ^ b;
    let count = 0;
    while (x !== 0n) {
        count += Number(x & 1n);
        x >>= 1n;
    }
    return count;
}

function loadImageFromUrl(url) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = url;
    });
}

async function loadPlaceholderHashes() {
    if (placeholderHashes.length > 0) return;
    const hashes = [];
    for (const refName of PLACEHOLDER_REFS) {
        try {
            const url = `${refName}`;
            const img = await loadImageFromUrl(url);
            const hash = computeDHash64(img);
            hashes.push(hash);
            console.log(`[Placeholder] ${refName} hash: 0x${hash.toString(16).padStart(16, '0')}`);
        } catch (err) {
            console.warn(`No se pudo cargar referencia ${refName}:`, err);
        }
    }
    placeholderHashes = hashes;
}

async function isPlaceholder(file) {
    if (placeholderHashes.length === 0) {
        await loadPlaceholderHashes();
    }
    if (placeholderHashes.length === 0) {
        return PLACEHOLDER_REFS.includes(file.name);
    }
    return new Promise((resolve) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            try {
                const hash = computeDHash64(img);
                let minDist = Infinity;
                for (const refHash of placeholderHashes) {
                    const d = hammingDistance64(hash, refHash);
                    if (d < minDist) minDist = d;
                }
                URL.revokeObjectURL(url);
                resolve(minDist <= PHASH_THRESHOLD);
            } catch (err) {
                URL.revokeObjectURL(url);
                resolve(PLACEHOLDER_REFS.includes(file.name));
            }
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            resolve(PLACEHOLDER_REFS.includes(file.name));
        };
        img.src = url;
    });
}

function tieneFondoBlanco(file) {
    return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
            const w = Math.min(img.width, 200);
            const h = Math.min(img.height, 200);
            hiddenCanvas.width = w;
            hiddenCanvas.height = h;
            ctx.drawImage(img, 0, 0, w, h);

            const patchSize = PATCH_SIZE;
            if (w < patchSize * 2 || h < patchSize * 2) {
                URL.revokeObjectURL(img.src);
                resolve(false);
                return;
            }

            const corners = [
                { x: 0, y: 0 },
                { x: w - patchSize, y: 0 },
                { x: 0, y: h - patchSize },
                { x: w - patchSize, y: h - patchSize }
            ];

            for (const corner of corners) {
                const patch = ctx.getImageData(corner.x, corner.y, patchSize, patchSize);
                let sum = 0;
                const pxCount = patch.data.length / 4;
                for (let i = 0; i < patch.data.length; i += 4) {
                    sum += 0.299 * patch.data[i] + 0.587 * patch.data[i + 1] + 0.114 * patch.data[i + 2];
                }
                const mean = sum / pxCount;
                if (mean < WHITE_BG_THRESHOLD) {
                    URL.revokeObjectURL(img.src);
                    resolve(false);
                    return;
                }
            }

            URL.revokeObjectURL(img.src);
            resolve(true);
        };
        img.onerror = () => resolve(false);
        img.src = URL.createObjectURL(file);
    });
}

// =====================================================
// Persistencia JSON por SKU: colores de cada imagen
// =====================================================
const SKU_COLORS_KEY = 'skuColorsDB';

function loadSkuColorsDB() {
    try {
        const raw = localStorage.getItem(SKU_COLORS_KEY);
        return raw ? JSON.parse(raw) : {};
    } catch (err) {
        console.warn('Error leyendo JSON de SKUs:', err);
        return {};
    }
}

function saveSkuColorsDB(db) {
    try {
        localStorage.setItem(SKU_COLORS_KEY, JSON.stringify(db));
    } catch (err) {
        console.warn('Error guardando JSON de SKUs:', err);
    }
}

function getSavedImageColor(sku, filename) {
    const db = loadSkuColorsDB();
    if (db[sku] && db[sku][filename]) {
        return db[sku][filename];
    }
    return null;
}

function saveImageColor(sku, filename, data) {
    const db = loadSkuColorsDB();
    if (!db[sku]) db[sku] = {};
    db[sku][filename] = {
        color: data.color,
        clusters: data.clusters,
        selectedClusterIndex: data.selectedClusterIndex,
        savedAt: new Date().toISOString()
    };
    saveSkuColorsDB(db);
}

function getSavedSku(sku) {
    const db = loadSkuColorsDB();
    return db[sku] || null;
}

function getSavedFilenames(sku) {
    const saved = getSavedSku(sku);
    return saved ? new Set(Object.keys(saved)) : new Set();
}

function clearSkuColorsDB() {
    try {
        localStorage.removeItem(SKU_COLORS_KEY);
    } catch (err) {
        console.warn('Error limpiando JSON de SKUs:', err);
    }
}

const DB_NAME = 'ColorExtractorDB';
const DB_VERSION = 2;
const STORE_NAME = 'images';
const HANDLES_STORE_NAME = 'folderHandles';

function openDB() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e) => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                db.createObjectStore(STORE_NAME, { keyPath: 'id', autoIncrement: true });
            }
            if (!db.objectStoreNames.contains(HANDLES_STORE_NAME)) {
                db.createObjectStore(HANDLES_STORE_NAME, { keyPath: 'key' });
            }
        };
        req.onsuccess = (e) => resolve(e.target.result);
        req.onerror = (e) => reject(e.target.error);
    });
}

async function saveFilesToDB(files) {
    const db = await openDB();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.clear();

    for (const file of files) {
        const arrayBuffer = await file.arrayBuffer();
        store.add({
            name: file.name,
            relativePath: file.webkitRelativePath,
            type: file.type,
            lastModified: file.lastModified,
            data: arrayBuffer
        });
    }

    return new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
    });
}

async function loadFilesFromDB() {
    const db = await openDB();
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();

    return new Promise((resolve, reject) => {
        req.onsuccess = () => {
            const results = req.result;
            if (results.length === 0) {
                resolve([]);
                return;
            }
            const files = results.map(r => {
                const blob = new Blob([r.data], { type: r.type });
                const file = new File([blob], r.name, {
                    type: r.type,
                    lastModified: r.lastModified
                });
                Object.defineProperty(file, 'webkitRelativePath', {
                    value: r.relativePath,
                    writable: false
                });
                return file;
            });
            resolve(files);
        };
        req.onerror = () => reject(req.error);
    });
}

async function clearDB() {
    const db = await openDB();
    const tx = db.transaction([STORE_NAME, HANDLES_STORE_NAME], 'readwrite');
    tx.objectStore(STORE_NAME).clear();
    tx.objectStore(HANDLES_STORE_NAME).clear();
    return new Promise((resolve) => { tx.oncomplete = resolve; });
}

// =====================================================
// Persistencia de FileSystemDirectoryHandle
// =====================================================
async function saveFolderHandle(key, handle) {
    const db = await openDB();
    const tx = db.transaction(HANDLES_STORE_NAME, 'readwrite');
    tx.objectStore(HANDLES_STORE_NAME).put({ key, handle, savedAt: Date.now() });
    return new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
    });
}

async function getFolderHandle(key) {
    const db = await openDB();
    const tx = db.transaction(HANDLES_STORE_NAME, 'readonly');
    const req = tx.objectStore(HANDLES_STORE_NAME).get(key);
    return new Promise((resolve) => {
        req.onsuccess = () => resolve(req.result?.handle || null);
        req.onerror = () => resolve(null);
    });
}

async function verifyAndRestoreHandle(key, statusEl) {
    const handle = await getFolderHandle(key);
    if (!handle) return null;
    try {
        // Pedir permiso al navegador para usar el handle
        const perm = await handle.queryPermission({ mode: 'readwrite' });
        if (perm === 'granted') {
            return handle;
        }
        const requested = await handle.requestPermission({ mode: 'readwrite' });
        if (requested === 'granted') {
            return handle;
        }
        return null;
    } catch (err) {
        console.warn(`No se pudo restaurar ${key}:`, err);
        return null;
    }
}

btnClearCache.addEventListener('click', async () => {
    await clearDB();
    clearSkuColorsDB();
    allProductData = [];
    productsGrid.innerHTML = '';
    btnDownloadAll.classList.add('disabled');
    btnDownloadAll.disabled = true;
    folderBtnText.textContent = 'Seleccionar carpeta de imágenes';
    folderStatus.textContent = 'Caché limpiado. Selecciona una carpeta.';
    btnClearCache.classList.add('hidden');
    lastStats = { folders: 0, total: 0, placeholders: 0, noBg: 0, valid: 0 };
    updateStatsPanel();
    updateDarkPanel();
});

darkenSlider.addEventListener('input', () => {
    darkenValue.textContent = darkenSlider.value + '%';
    updateAllDarkened();
    updateModalBgPreview();
});

whiteThreshold.addEventListener('input', () => {
    thresholdValue.textContent = whiteThreshold.value;
});

darkThreshold.addEventListener('input', () => {
    darkThresholdValue.textContent = darkThreshold.value;
    updateAllDarkened();
    updateDarkPanel();
    updateModalBgPreview();
});

kClusters.addEventListener('input', () => {
    kClustersValue.textContent = kClusters.value;
});

// Reprosesamiento cuando cambia K (con debounce)
let kChangeTimeout = null;
kClusters.addEventListener('change', async () => {
    if (allProductData.length === 0) return;
    const files = [];
    for (const product of allProductData) {
        for (const img of product.images) {
            files.push(img.file);
        }
    }
    const folderMap = {};
    for (const product of allProductData) {
        folderMap[product.name] = product.images.map(i => i.file);
    }
    loadingSection.classList.remove('hidden');
    loadingDetail.textContent = 'Reprocesando clusters...';
    await processFiles(files);
});

folderInput.addEventListener('change', async (e) => {
    const allFiles = Array.from(e.target.files).filter(f =>
        /\.(png|jpe?g|webp|bmp|gif)$/i.test(f.name)
    );

    if (allFiles.length === 0) {
        folderStatus.textContent = 'No se encontraron imágenes';
        return;
    }

    // Contar carpetas y placeholders antes de filtrar
    const folderSet = new Set();
    for (const f of allFiles) {
        const parts = f.webkitRelativePath.split('/');
        const folderName = parts.length > 2 ? parts[1] : parts[0];
        folderSet.add(folderName);
    }

    // Pre-cargar hashes de placeholders de referencia
    await loadPlaceholderHashes();

    // Detectar placeholders por dHash (con conteo de progreso)
    loadingSection.classList.remove('hidden');
    loadingDetail.textContent = `Detectando placeholders (0/${allFiles.length})...`;
    const placeholderFlags = [];
    for (let i = 0; i < allFiles.length; i++) {
        const isPh = await isPlaceholder(allFiles[i]);
        placeholderFlags.push(isPh);
        if (i % 5 === 0 || i === allFiles.length - 1) {
            loadingDetail.textContent = `Detectando placeholders (${i + 1}/${allFiles.length})...`;
        }
    }
    loadingSection.classList.add('hidden');

    const placeholderCount = placeholderFlags.filter(x => x).length;
    const files = allFiles.filter((_, idx) => !placeholderFlags[idx]);

    try {
        await saveFilesToDB(files);
    } catch (err) {
        console.warn('No se pudo guardar en IndexedDB:', err);
    }

    await processFiles(files, {
        folders: folderSet.size,
        placeholders: placeholderCount
    });
});

async function processFiles(files, inputStats = null) {
    const relativePaths = files.map(f => f.webkitRelativePath);
    const folderMap = {};

    for (let i = 0; i < files.length; i++) {
        const parts = relativePaths[i].split('/');
        const folderName = parts.length > 2 ? parts[1] : parts[0];

        if (!folderMap[folderName]) folderMap[folderName] = [];
        folderMap[folderName].push(files[i]);
    }

    const folderCount = Object.keys(folderMap).length;
    folderStatus.textContent = `${files.length} imágenes en ${folderCount} carpetas`;
    folderBtnText.textContent = 'Cambiar carpeta';

    loadingSection.classList.remove('hidden');
    productsGrid.innerHTML = '';
    allProductData = [];

    const threshold = parseInt(whiteThreshold.value);
    const kValue = parseInt(kClusters.value);
    const entries = Object.entries(folderMap);

    // Stats acumuladas
    let noBgCount = 0;
    let validCount = 0;
    const skippedFiles = [];

    for (let i = 0; i < entries.length; i++) {
        const [folderName, folderFiles] = entries[i];
        loadingDetail.textContent = `Verificando ${folderName} (${i + 1}/${entries.length})...`;

        const productData = {
            name: folderName,
            images: [],
            vividColor: null
        };

        for (const file of folderFiles) {
            try {
                // 1) Verificar si ya hay color guardado para este archivo
                const saved = getSavedImageColor(folderName, file.name);
                if (saved && saved.color) {
                    productData.images.push({
                        filename: file.name,
                        file: file,
                        originalColor: saved.color,
                        clusters: saved.clusters || [],
                        selectedClusterIndex: saved.selectedClusterIndex || 0,
                        url: URL.createObjectURL(file)
                    });
                    validCount++;
                    continue;
                }

                // 2) Si no hay color guardado, verificar fondo blanco
                const hasWhiteBg = await tieneFondoBlanco(file);
                if (!hasWhiteBg) {
                    noBgCount++;
                    skippedFiles.push(file.name);
                    continue;
                }

                // 3) Si tiene fondo blanco, hacer clustering
                const clusters = await extractImageClusters(file, threshold, kValue);
                const bestCluster = selectBestClusterFromImage(clusters);
                const colorData = bestCluster ? bestCluster.color : { r: 128, g: 128, b: 128 };

                // 4) Guardar el resultado en el JSON persistente
                saveImageColor(folderName, file.name, {
                    color: colorData,
                    clusters: clusters,
                    selectedClusterIndex: bestCluster ? clusters.indexOf(bestCluster) : 0
                });

                productData.images.push({
                    filename: file.name,
                    file: file,
                    originalColor: colorData,
                    clusters: clusters,
                    selectedClusterIndex: bestCluster ? clusters.indexOf(bestCluster) : 0,
                    url: URL.createObjectURL(file)
                });
                validCount++;
            } catch (err) {
                console.warn(`Error procesando ${file.name}:`, err);
            }
        }

        if (productData.images.length > 0) {
            productData.vividColor = getMostVividColor(productData.images);
            allProductData.push(productData);
        }
    }

    // Actualizar panel de estadísticas
    lastStats = {
        folders: inputStats ? inputStats.folders : folderCount,
        total: files.length + (inputStats ? inputStats.placeholders : 0),
        placeholders: inputStats ? inputStats.placeholders : 0,
        noBg: noBgCount,
        valid: validCount
    };
    updateStatsPanel();

    loadingSection.classList.add('hidden');
    renderProducts();
    updateDarkPanel();
    btnDownloadAll.classList.remove('disabled');
    btnDownloadAll.disabled = false;
    btnClearCache.classList.remove('hidden');
}

function updateStatsPanel() {
    if (lastStats.total === 0) {
        statsPanel.classList.add('hidden');
        return;
    }
    statsPanel.classList.remove('hidden');
    statFolders.textContent = lastStats.folders;
    statTotal.textContent = lastStats.total;
    statPlaceholders.textContent = lastStats.placeholders;
    statNoBg.textContent = lastStats.noBg;
    statValid.textContent = lastStats.valid;
}

function extractImageClusters(file, whiteThreshold, kValue) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
            const w = Math.min(img.width, 200);
            const h = Math.min(img.height, 200);
            hiddenCanvas.width = w;
            hiddenCanvas.height = h;
            ctx.drawImage(img, 0, 0, w, h);

            const imageData = ctx.getImageData(0, 0, w, h);
            const pixels = [];
            const data = imageData.data;

            for (let i = 0; i < data.length; i += 4) {
                const r = data[i];
                const g = data[i + 1];
                const b = data[i + 2];
                const a = data[i + 3];

                if (a < 128) continue;
                if (r > whiteThreshold && g > whiteThreshold && b > whiteThreshold) continue;

                pixels.push([r, g, b]);
            }

            URL.revokeObjectURL(img.src);

            if (pixels.length < 10) {
                resolve([{
                    color: { r: 128, g: 128, b: 128 },
                    hsv: rgbToHsv(128, 128, 128),
                    lum: 128,
                    size: 1,
                    frequency: 1
                }]);
                return;
            }

            const sampled = samplePixels(pixels, 1500);
            const clusters = kMeansAllClusters(sampled, kValue, 12);
            resolve(clusters);
        };
        img.onerror = reject;
        img.src = URL.createObjectURL(file);
    });
}

function selectBestClusterFromImage(clusters) {
    if (!clusters || clusters.length === 0) return null;

    // Paso 1: descartar clusters muy oscuros (luminancia < 35) y blancos
    const vividCandidates = clusters.filter(c => c.lum >= 35 && c.hsv.s >= 20);
    if (vividCandidates.length > 0) {
        // Ponderar: saturacion pesa mas, pero tambien la frecuencia
        const scored = vividCandidates.map(c => ({
            ...c,
            score: (c.hsv.s * 1.5) + (c.lum / 10) + (c.frequency * 30)
        }));
        scored.sort((a, b) => b.score - a.score);
        return scored[0];
    }

    // Paso 2: si todos son oscuros, tomar el menos oscuro y con mas frecuencia
    const sorted = clusters.slice().sort((a, b) => {
        const scoreA = a.lum + (a.frequency * 20);
        const scoreB = b.lum + (b.frequency * 20);
        return scoreB - scoreA;
    });
    return sorted[0];
}

function samplePixels(pixels, maxSamples) {
    if (pixels.length <= maxSamples) return pixels;
    const sampled = [];
    const step = pixels.length / maxSamples;
    for (let i = 0; i < maxSamples; i++) {
        sampled.push(pixels[Math.floor(i * step)]);
    }
    return sampled;
}

function kMeansAllClusters(pixels, k, maxIter) {
    let centroids = initCentroids(pixels, k);

    for (let iter = 0; iter < maxIter; iter++) {
        const clusters = Array.from({ length: k }, () => []);

        for (const pixel of pixels) {
            let minDist = Infinity;
            let closest = 0;
            for (let c = 0; c < k; c++) {
                const dist = colorDistance(pixel, centroids[c]);
                if (dist < minDist) {
                    minDist = dist;
                    closest = c;
                }
            }
            clusters[closest].push(pixel);
        }

        let converged = true;
        for (let c = 0; c < k; c++) {
            if (clusters[c].length === 0) continue;
            const newCentroid = averageColor(clusters[c]);
            if (colorDistance(centroids[c], newCentroid) > 2) {
                converged = false;
            }
            centroids[c] = newCentroid;
        }

        if (converged) break;
    }

    const clusterSizes = Array.from({ length: k }, () => 0);
    for (const pixel of pixels) {
        let minDist = Infinity;
        let closest = 0;
        for (let c = 0; c < k; c++) {
            const dist = colorDistance(pixel, centroids[c]);
            if (dist < minDist) {
                minDist = dist;
                closest = c;
            }
        }
        clusterSizes[closest]++;
    }

    const totalSize = pixels.length;
    const clusters = [];
    for (let c = 0; c < k; c++) {
        const color = {
            r: Math.round(centroids[c][0]),
            g: Math.round(centroids[c][1]),
            b: Math.round(centroids[c][2])
        };
        const hsv = rgbToHsv(color.r, color.g, color.b);
        const lum = luminance(color);
        clusters.push({
            color: color,
            hsv: hsv,
            lum: lum,
            size: clusterSizes[c],
            frequency: clusterSizes[c] / totalSize
        });
    }

    // Ordenar por frecuencia descendente
    clusters.sort((a, b) => b.size - a.size);
    return clusters;
}

function initCentroids(pixels, k) {
    const centroids = [];
    const step = Math.floor(pixels.length / k);
    for (let i = 0; i < k; i++) {
        centroids.push([...pixels[i * step]]);
    }
    return centroids;
}

function colorDistance(c1, c2) {
    const dr = c1[0] - c2[0];
    const dg = c1[1] - c2[1];
    const db = c1[2] - c2[2];
    return dr * dr + dg * dg + db * db;
}

function averageColor(pixels) {
    let r = 0, g = 0, b = 0;
    for (const p of pixels) {
        r += p[0];
        g += p[1];
        b += p[2];
    }
    const len = pixels.length;
    return [r / len, g / len, b / len];
}

function rgbToHsv(r, g, b) {
    r /= 255;
    g /= 255;
    b /= 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    let h = 0;
    const s = max === 0 ? 0 : d / max;
    const v = max;

    if (d !== 0) {
        if (max === r) {
            h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
        } else if (max === g) {
            h = ((b - r) / d + 2) / 6;
        } else {
            h = ((r - g) / d + 4) / 6;
        }
    }

    return { h: h * 360, s: s * 100, v: v * 100 };
}

function hsvToRgb(h, s, v) {
    h /= 360;
    s /= 100;
    v /= 100;
    let r, g, b;
    const i = Math.floor(h * 6);
    const f = h * 6 - i;
    const p = v * (1 - s);
    const q = v * (1 - f * s);
    const t = v * (1 - (1 - f) * s);
    switch (i % 6) {
        case 0: r = v; g = t; b = p; break;
        case 1: r = q; g = v; b = p; break;
        case 2: r = p; g = v; b = t; break;
        case 3: r = p; g = q; b = v; break;
        case 4: r = t; g = p; b = v; break;
        case 5: r = v; g = p; b = q; break;
    }
    return {
        r: Math.round(r * 255),
        g: Math.round(g * 255),
        b: Math.round(b * 255)
    };
}

function getMostVividColor(images) {
    if (images.length === 0) return { r: 128, g: 128, b: 128 };

    // Cada imagen ya tiene su mejor cluster seleccionado.
    // Ahora elegir el mas colorido entre las imagenes del SKU.
    const candidates = images.map(img => {
        const c = img.originalColor;
        const hsv = rgbToHsv(c.r, c.g, c.b);
        return { color: c, hsv: hsv, lum: luminance(c) };
    });

    // Preferir colores coloridos y luminosos
    const vividCandidates = candidates.filter(c => c.hsv.s >= 25 && c.lum >= 50);
    if (vividCandidates.length > 0) {
        const scored = vividCandidates.map(c => ({
            ...c,
            score: (c.hsv.s * 1.5) + (c.lum / 5)
        }));
        scored.sort((a, b) => b.score - a.score);
        return scored[0].color;
    }

    // Si no hay coloridos, tomar el menos gris y mas luminoso
    const sortedByScore = candidates.map(c => ({
        ...c,
        score: c.lum + (c.hsv.s * 3)
    })).sort((a, b) => b.score - a.score);

    return sortedByScore[0].color;
}

function darkenColor(color, factor) {
    const f = 1 - factor / 100;
    return {
        r: Math.round(color.r * f),
        g: Math.round(color.g * f),
        b: Math.round(color.b * f)
    };
}

const DEFAULT_DARK_THRESHOLD = 20;
const TARGET_V_VALUE = 35;

function getDarkThreshold() {
    return parseInt(darkThreshold.value);
}

function luminance(color) {
    return 0.299 * color.r + 0.587 * color.g + 0.114 * color.b;
}

function lightenColorHSV(color) {
    const hsv = rgbToHsv(color.r, color.g, color.b);
    const isVeryDark = hsv.v < 15;

    if (!isVeryDark) {
        return { r: color.r, g: color.g, b: color.b, wasLightened: false };
    }

    const targetV = Math.max(hsv.v, TARGET_V_VALUE);
    const rgb = hsvToRgb(hsv.h, hsv.s, targetV);
    return { ...rgb, wasLightened: true };
}

function processVividAndDark(vividColor, factor) {
    const dark = darkenColor(vividColor, factor);
    const threshold = getDarkThreshold();
    const darkLum = luminance(dark);
    const isVeryDark = darkLum < threshold;

    const lightened = lightenColorHSV(dark);

    return {
        vivid: vividColor,
        dark: dark,
        lightened: { r: lightened.r, g: lightened.g, b: lightened.b },
        wasLightened: lightened.wasLightened,
        darkLum: darkLum
    };
}

function rgbToHex(color) {
    const toHex = (n) => n.toString(16).padStart(2, '0');
    return `#${toHex(color.r)}${toHex(color.g)}${toHex(color.b)}`;
}

function rgbString(color) {
    return `rgb(${color.r}, ${color.g}, ${color.b})`;
}

function renderProducts() {
    productsGrid.innerHTML = '';

    for (const product of allProductData) {
        const card = document.createElement('div');
        card.className = 'product-card';

        const header = document.createElement('div');
        header.className = 'product-card-header';
        header.innerHTML = `
            <span class="product-name">${product.name}</span>
            <span class="product-count">${product.images.length} img</span>
        `;
        card.appendChild(header);

        const vividBar = document.createElement('div');
        vividBar.className = 'product-vivid-bar';
        const processed = processVividAndDark(product.vividColor, parseInt(darkenSlider.value));
        const warningHtml = processed.wasLightened
            ? `<span class="dark-warning" title="El color oscurecido era demasiado oscuro, se aclaró automáticamente">Tono muy oscuro, se aclaró</span>`
            : '';
        vividBar.innerHTML = `
            <span class="vivid-label">Vivo:</span>
            <div class="vivid-swatch" style="background:${rgbString(product.vividColor)}"></div>
            <span class="vivid-hex">${rgbToHex(product.vividColor)}</span>
            <span class="color-arrow">→</span>
            <div class="vivid-swatch darkened-swatch" data-original='${JSON.stringify(product.vividColor)}' data-lightened='${processed.wasLightened}' style="background:${rgbString(processed.dark)}"></div>
            <span class="vivid-hex darkened-hex">${rgbToHex(processed.dark)}</span>
            ${warningHtml}
        `;
        card.appendChild(vividBar);

        const imagesContainer = document.createElement('div');
        imagesContainer.className = 'product-images';

        for (const imgData of product.images) {
            const item = document.createElement('div');
            item.className = 'image-item';
            item.addEventListener('click', () => openModal(product, imgData));

            const thumb = document.createElement('img');
            thumb.className = 'image-thumb';
            thumb.src = imgData.url;
            thumb.alt = imgData.filename;

            const info = document.createElement('div');
            info.className = 'image-info';

            const filename = document.createElement('div');
            filename.className = 'image-filename';
            filename.textContent = imgData.filename;

            const colorRow = document.createElement('div');
            colorRow.className = 'color-row';

            const origSwatch = document.createElement('div');
            origSwatch.className = 'mini-swatch';
            origSwatch.style.background = rgbString(imgData.originalColor);
            origSwatch.title = rgbToHex(imgData.originalColor);

            const origHex = document.createElement('span');
            origHex.className = 'mini-hex';
            origHex.textContent = rgbToHex(imgData.originalColor);

            const arrow = document.createElement('span');
            arrow.className = 'color-arrow';
            arrow.textContent = '→';

            const darkSwatch = document.createElement('div');
            darkSwatch.className = 'mini-swatch darkened-swatch';
            darkSwatch.dataset.original = JSON.stringify(imgData.originalColor);

            const darkHex = document.createElement('span');
            darkHex.className = 'mini-hex darkened-hex';

            const factor = parseInt(darkenSlider.value);
            const darkColor = darkenColor(imgData.originalColor, factor);
            darkSwatch.style.background = rgbString(darkColor);
            darkHex.textContent = rgbToHex(darkColor);

            colorRow.appendChild(origSwatch);
            colorRow.appendChild(origHex);
            colorRow.appendChild(arrow);
            colorRow.appendChild(darkSwatch);
            colorRow.appendChild(darkHex);

            // Clusters de la imagen
            const clustersRow = document.createElement('div');
            clustersRow.className = 'clusters-row';
            if (imgData.clusters && imgData.clusters.length > 0) {
                imgData.clusters.forEach((cluster, idx) => {
                    const cs = document.createElement('div');
                    cs.className = 'cluster-swatch' + (idx === imgData.selectedClusterIndex ? ' selected' : '');
                    cs.style.background = rgbString(cluster.color);
                    cs.title = `Cluster ${idx + 1} | Color: ${rgbToHex(cluster.color)} | Freq: ${(cluster.frequency * 100).toFixed(1)}% | Sat: ${cluster.hsv.s.toFixed(0)}% | Lum: ${cluster.lum.toFixed(0)}`;
                    clustersRow.appendChild(cs);
                });
            }
            const clustersLabel = document.createElement('span');
            clustersLabel.className = 'clusters-label';
            clustersLabel.textContent = 'K-clusters:';
            clustersRow.insertBefore(clustersLabel, clustersRow.firstChild);

            info.appendChild(filename);
            info.appendChild(colorRow);
            info.appendChild(clustersRow);

            item.appendChild(thumb);
            item.appendChild(info);
            imagesContainer.appendChild(item);
        }

        card.appendChild(imagesContainer);
        productsGrid.appendChild(card);
    }
}

function updateAllDarkened() {
    const factor = parseInt(darkenSlider.value);
    const swatches = document.querySelectorAll('.darkened-swatch');
    const hexes = document.querySelectorAll('.darkened-hex');

    swatches.forEach((swatch, i) => {
        const orig = JSON.parse(swatch.dataset.original);
        const processed = processVividAndDark(orig, factor);
        swatch.style.background = rgbString(processed.dark);
        if (hexes[i]) hexes[i].textContent = rgbToHex(processed.dark);
        swatch.dataset.lightened = processed.wasLightened;
    });

    updateAllWarnings();
}

function updateDarkPanel() {
    if (allProductData.length === 0) {
        darkDetectionPanel.classList.add('hidden');
        return;
    }

    const factor = parseInt(darkenSlider.value);
    const darkItems = [];

    for (const product of allProductData) {
        const dark = darkenColor(product.vividColor, factor);
        const darkLum = luminance(dark);
        const threshold = getDarkThreshold();
        if (darkLum < threshold) {
            const lightened = lightenColor(dark);
            darkItems.push({
                name: product.name,
                originalDark: dark,
                finalColor: { r: lightened.r, g: lightened.g, b: lightened.b },
                darkLum: darkLum
            });
        }
    }

    if (darkItems.length === 0) {
        darkDetectionPanel.classList.add('hidden');
        return;
    }

    darkDetectionPanel.classList.remove('hidden');
    darkPanelCount.textContent = darkItems.length;
    darkPanelList.innerHTML = '';

    for (const item of darkItems) {
        const el = document.createElement('div');
        el.className = 'dark-panel-item';
        el.innerHTML = `
            <div class="dark-panel-swatch" style="background:${rgbString(item.originalDark)}">
                <div class="dark-panel-swatch-overlay" style="background:${rgbString(item.finalColor)}"></div>
            </div>
            <div style="flex:1;min-width:0">
                <div class="dark-panel-name" title="${item.name}">${item.name}</div>
                <div class="dark-panel-hexes">
                    <span class="dark-panel-hex-from">${rgbToHex(item.originalDark)}</span>
                    <span>→</span>
                    <span class="dark-panel-hex-to">${rgbToHex(item.finalColor)}</span>
                </div>
            </div>
        `;
        darkPanelList.appendChild(el);
    }
}

function updateAllWarnings() {
    const factor = parseInt(darkenSlider.value);
    const warnings = document.querySelectorAll('.dark-warning');
    const cards = document.querySelectorAll('.product-vivid-bar');

    cards.forEach((bar) => {
        const swatch = bar.querySelector('.darkened-swatch');
        if (!swatch) return;
        const orig = JSON.parse(swatch.dataset.original);
        const processed = processVividAndDark(orig, factor);
        const existingWarning = bar.querySelector('.dark-warning');

        if (processed.wasLightened && !existingWarning) {
            const warn = document.createElement('span');
            warn.className = 'dark-warning';
            warn.title = 'El color oscurecido era demasiado oscuro, se aclaró automáticamente';
            warn.textContent = 'Tono muy oscuro, se aclaró';
            bar.appendChild(warn);
        } else if (!processed.wasLightened && existingWarning) {
            existingWarning.remove();
        }
    });
}

function generateCanvas1024(color) {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 1024;
    const cctx = canvas.getContext('2d');
    cctx.fillStyle = rgbString(color);
    cctx.fillRect(0, 0, 1024, 1024);
    return canvas;
}

function openModal(product, imgData) {
    const factor = parseInt(darkenSlider.value);
    const vividColor = product.vividColor;
    const processed = processVividAndDark(vividColor, factor);
    const darkVivid = processed.dark;

    modalProductName.textContent = product.name;
    modalFilename.textContent = imgData.filename;
    modalImage.src = imgData.url;

    const img = new Image();
    img.onload = () => {
        modalResolution.textContent = `${img.naturalWidth} x ${img.naturalHeight}`;
    };
    img.src = imgData.url;

    modalVividSwatch.style.background = rgbString(vividColor);
    modalVividHex.textContent = rgbToHex(vividColor);

    currentBgNormal = generateCanvas1024(vividColor);
    currentBgDark = generateCanvas1024(darkVivid);

    modalBgNormal.style.background = rgbString(vividColor);
    modalBgDark.style.background = rgbString(darkVivid);

    const lumN = luminance(vividColor) / 255;
    modalBgNormal.querySelector('span').style.color = lumN > 0.5 ? 'rgba(0,0,0,0.5)' : 'rgba(255,255,255,0.5)';

    const lumD = luminance(darkVivid) / 255;
    modalBgDark.querySelector('span').style.color = lumD > 0.5 ? 'rgba(0,0,0,0.5)' : 'rgba(255,255,255,0.5)';

    let info = document.getElementById('modalDarkenInfo');
    if (!info) {
        info = document.createElement('p');
        info.id = 'modalDarkenInfo';
        info.className = 'lighten-info';
        modalBgDark.parentElement.appendChild(info);
    }
    info.textContent = processed.wasLightened
        ? 'Tono muy oscuro, se aclaró automáticamente'
        : '';

    modalOverlay.classList.remove('hidden');
}

function updateModalBgPreview() {
    if (modalOverlay.classList.contains('hidden')) return;
    const productName = modalProductName.textContent;
    const product = allProductData.find(p => p.name === productName);
    if (!product) return;

    const factor = parseInt(darkenSlider.value);
    const processed = processVividAndDark(product.vividColor, factor);
    const darkVivid = processed.dark;

    currentBgDark = generateCanvas1024(darkVivid);
    modalBgDark.style.background = rgbString(darkVivid);

    const lumD = luminance(darkVivid) / 255;
    modalBgDark.querySelector('span').style.color = lumD > 0.5 ? 'rgba(0,0,0,0.5)' : 'rgba(255,255,255,0.5)';

    let info = document.getElementById('modalDarkenInfo');
    if (!info) {
        info = document.createElement('p');
        info.id = 'modalDarkenInfo';
        info.className = 'lighten-info';
        modalBgDark.parentElement.appendChild(info);
    }
    info.textContent = processed.wasLightened
        ? 'Tono muy oscuro, se aclaró automáticamente'
        : '';
}

modalClose.addEventListener('click', () => {
    modalOverlay.classList.add('hidden');
});

modalOverlay.addEventListener('click', (e) => {
    if (e.target === modalOverlay) {
        modalOverlay.classList.add('hidden');
    }
});

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        modalOverlay.classList.add('hidden');
    }
});

btnDownloadNormal.addEventListener('click', () => {
    if (!currentBgNormal) return;
    const link = document.createElement('a');
    link.download = `${modalProductName.textContent}_fondo_normal_1024x1024.png`;
    link.href = currentBgNormal.toDataURL('image/png');
    link.click();
});

btnDownloadDark.addEventListener('click', () => {
    if (!currentBgDark) return;
    const link = document.createElement('a');
    link.download = `${modalProductName.textContent}_fondo_oscurecido_1024x1024.png`;
    link.href = currentBgDark.toDataURL('image/png');
    link.click();
});

btnDownloadAll.addEventListener('click', async () => {
    if (allProductData.length === 0) return;

    const factor = parseInt(darkenSlider.value);

    if (window.showDirectoryPicker) {
        try {
            const dirHandle = await window.showDirectoryPicker({ mode: 'readwrite' });
            const rootHandle = await dirHandle.getDirectoryHandle('colores-vivos', { create: true });

            btnDownloadAll.textContent = 'Descargando...';
            btnDownloadAll.disabled = true;

            for (const product of allProductData) {
                const skuHandle = await rootHandle.getDirectoryHandle(product.name, { create: true });
                const processed = processVividAndDark(product.vividColor, factor);

                const fv = await skuHandle.getFileHandle(`${product.name}_vivo.png`, { create: true });
                const wv = await fv.createWritable();
                const cv = generateCanvas1024(product.vividColor);
                await wv.write(await new Promise(r => cv.toBlob(r, 'image/png')));
                await wv.close();

                const fd = await skuHandle.getFileHandle(`${product.name}_oscurecido.png`, { create: true });
                const wd = await fd.createWritable();
                const cd = generateCanvas1024(processed.dark);
                await wd.write(await new Promise(r => cd.toBlob(r, 'image/png')));
                await wd.close();

                const fl = await skuHandle.getFileHandle(`${product.name}_aclarado.png`, { create: true });
                const wl = await fl.createWritable();
                const cl = generateCanvas1024(processed.lightened);
                await wl.write(await new Promise(r => cl.toBlob(r, 'image/png')));
                await wl.close();
            }

            btnDownloadAll.textContent = 'Descargados OK!';
            setTimeout(() => {
                btnDownloadAll.textContent = 'Descargar fondos vivos (todos los SKU)';
                btnDownloadAll.disabled = false;
            }, 2000);
        } catch (err) {
            if (err.name !== 'AbortError') {
                console.error('Error descargando:', err);
            }
            btnDownloadAll.textContent = 'Descargar fondos vivos (todos los SKU)';
            btnDownloadAll.disabled = false;
        }
    } else {
        for (const product of allProductData) {
            const processed = processVividAndDark(product.vividColor, factor);

            const canvasV = generateCanvas1024(product.vividColor);
            const linkV = document.createElement('a');
            linkV.download = `${product.name}_vivo_1024x1024.png`;
            linkV.href = canvasV.toDataURL('image/png');
            linkV.click();
            await new Promise(r => setTimeout(r, 300));

            const canvasD = generateCanvas1024(processed.dark);
            const linkD = document.createElement('a');
            linkD.download = `${product.name}_oscurecido_1024x1024.png`;
            linkD.href = canvasD.toDataURL('image/png');
            linkD.click();
            await new Promise(r => setTimeout(r, 300));

            const canvasL = generateCanvas1024(processed.lightened);
            const linkL = document.createElement('a');
            linkL.download = `${product.name}_aclarado_1024x1024.png`;
            linkL.href = canvasL.toDataURL('image/png');
            linkL.click();
            await new Promise(r => setTimeout(r, 300));
        }
    }
});

(async () => {
    try {
        const files = await loadFilesFromDB();
        if (files.length > 0) {
            folderStatus.textContent = 'Cargando datos guardados...';
            const folderSet = new Set();
            for (const f of files) {
                const parts = f.webkitRelativePath.split('/');
                const folderName = parts.length > 2 ? parts[1] : parts[0];
                folderSet.add(folderName);
            }
            await processFiles(files, { folders: folderSet.size, placeholders: 0 });
        }
    } catch (err) {
        console.warn('No se pudieron cargar datos guardados:', err);
    }

    // Intentar restaurar las rutas de carpetas guardadas en background
    // (no bloquea la app; si requiere permiso, lo pedirá cuando el usuario entre al modo composición)
    try {
        const reg = await getFolderHandle('reg');
        const bg = await getFolderHandle('bg');
        const out = await getFolderHandle('out');
        if (reg || bg || out) {
            regFolderStatus.textContent = reg ? reg.name + ' (pendiente permiso)' : 'No seleccionada';
            bgFolderStatus.textContent = bg ? bg.name + ' (pendiente permiso)' : 'No seleccionada';
            outFolderStatus.textContent = out ? out.name + ' (pendiente permiso)' : 'No seleccionada';
        }
    } catch (err) {
        // Silenciar
    }
})();

// =====================================================
// MODO COMPOSICIÓN
// =====================================================
const COMFY_WORKFLOW_FILES = [
    'Colocar Imagen Producto a Fondo.json',
    'Colocar Imagen a Fondo Simple P1.json'
];
let comfyWorkflowTemplate = null;

function isPromptWorkflowFormat(obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
    const nodes = Object.values(obj);
    if (nodes.length === 0) return false;
    let validNodes = 0;
    for (const node of nodes) {
        if (node && typeof node === 'object' && typeof node.class_type === 'string' && node.inputs && typeof node.inputs === 'object') {
            validNodes++;
        }
    }
    return validNodes > 0;
}

function extractPromptWorkflow(workflowJson) {
    if (workflowJson && isPromptWorkflowFormat(workflowJson.prompt)) {
        return workflowJson.prompt;
    }
    if (isPromptWorkflowFormat(workflowJson)) {
        return workflowJson;
    }
    return null;
}

async function loadComfyWorkflow() {
    if (comfyWorkflowTemplate) return comfyWorkflowTemplate;
    let lastError = null;

    for (const workflowFile of COMFY_WORKFLOW_FILES) {
        try {
            const res = await fetch(encodeURI(workflowFile));
            if (!res.ok) throw new Error(`No se pudo cargar ${workflowFile}: ${res.status}`);
            const wf = await res.json();
            const promptWorkflow = extractPromptWorkflow(wf);
            if (!promptWorkflow) {
                throw new Error(`Formato no compatible para API /prompt en ${workflowFile}`);
            }
            comfyWorkflowTemplate = promptWorkflow;
            console.log(`Workflow cargado (${workflowFile}). Nodos:`, Object.keys(comfyWorkflowTemplate).length);
            return comfyWorkflowTemplate;
        } catch (err) {
            lastError = err;
            console.warn(`No se pudo usar ${workflowFile}:`, err);
        }
    }

    console.error('Error cargando workflow:', lastError);
    throw lastError || new Error('No se pudo cargar ningún workflow compatible');
}

const modeClusteringBtn = document.getElementById('modeClustering');
const modeCompositionBtn = document.getElementById('modeComposition');
const compositionSection = document.getElementById('compositionSection');
const productsGridSection = document.getElementById('productsGrid');
const controlsSection = document.querySelector('.controls');
const statsPanelSection = document.getElementById('statsPanel');
const darkPanelSection = document.getElementById('darkDetectionPanel');
const loadingSectionEl = document.getElementById('loadingSection');
const headerControlsBlock = document.getElementById('headerControlsBlock');

const regFolderText = document.getElementById('regFolderText');
const outFolderText = document.getElementById('outFolderText');
const bgFolderText = document.getElementById('bgFolderText');
const regFolderStatus = document.getElementById('regFolderStatus');
const outFolderStatus = document.getElementById('outFolderStatus');
const bgFolderStatus = document.getElementById('bgFolderStatus');
const comfyUrlInput = document.getElementById('comfyUrl');
const btnCheckComfyUI = document.getElementById('btnCheckComfyUI');
const comfyStatus = document.getElementById('comfyStatus');
const btnProcessNext = document.getElementById('btnProcessNext');
const btnProcessAll = document.getElementById('btnProcessAll');
const btnStopProcess = document.getElementById('btnStopProcess');
const progressPanel = document.getElementById('progressPanel');
const progressBarFill = document.getElementById('progressBarFill');
const progressText = document.getElementById('progressText');
const progressCurrentSku = document.getElementById('progressCurrentSku');
const progressCurrentImage = document.getElementById('progressCurrentImage');
const compositionGallery = document.getElementById('compositionGallery');

let regFolderHandle = null;
let outFolderHandle = null;
let bgFolderHandle = null;
let bgFileCache = {}; // sku -> { oscurecido: File, vivo: File, aclarado: File }
let progressData = null;
let isProcessing = false;
let shouldStop = false;
let compositionBlobs = {}; // filename -> blob URL del resultado

modeClusteringBtn.addEventListener('click', () => setMode('clustering'));
modeCompositionBtn.addEventListener('click', () => setMode('composition'));

async function setMode(mode) {
    if (mode === 'clustering') {
        modeClusteringBtn.classList.add('active');
        modeCompositionBtn.classList.remove('active');
        controlsSection.classList.remove('hidden');
        statsPanelSection.classList.remove('hidden');
        darkPanelSection.classList.remove('hidden');
        loadingSectionEl.classList.remove('hidden');
        productsGridSection.classList.remove('hidden');
        compositionSection.classList.add('hidden');
    } else {
        modeCompositionBtn.classList.add('active');
        modeClusteringBtn.classList.remove('active');
        controlsSection.classList.add('hidden');
        statsPanelSection.classList.add('hidden');
        darkPanelSection.classList.add('hidden');
        productsGridSection.classList.add('hidden');
        loadingSectionEl.classList.add('hidden');
        compositionSection.classList.remove('hidden');
        // Auto-restaurar las rutas guardadas si existen
        await restoreFolderHandles();
        refreshProcessButtons();
    }
}

regFolderText.addEventListener('click', async () => {
    if (!window.showDirectoryPicker) {
        regFolderStatus.textContent = '❌ Navegador no soporta selección de carpetas';
        regFolderStatus.style.color = '#ff6b6b';
        alert('Tu navegador no soporta selección de carpetas nativa (File System Access API). Usa Chrome, Edge o derivados de Chromium recientes.');
        return;
    }
    try {
        regFolderHandle = await window.showDirectoryPicker({ mode: 'readwrite' });
        regFolderStatus.textContent = regFolderHandle.name;
        regFolderStatus.classList.add('connected');
        regFolderStatus.style.color = '';
        await saveFolderHandle('reg', regFolderHandle);
        // Cargar progreso existente si hay
        await loadProgressFromFolder();
        refreshProcessButtons();
        renderGallery();
    } catch (err) {
        if (err.name === 'AbortError') return;
        regFolderStatus.textContent = '❌ ' + (err.message || err.name || 'Error desconocido');
        regFolderStatus.style.color = '#ff6b6b';
        console.error('Error seleccionando carpeta de registro:', err);
    }
});

outFolderText.addEventListener('click', async () => {
    if (!window.showDirectoryPicker) {
        outFolderStatus.textContent = '❌ Navegador no soporta selección de carpetas';
        outFolderStatus.style.color = '#ff6b6b';
        alert('Tu navegador no soporta selección de carpetas nativa (File System Access API). Usa Chrome, Edge o derivados de Chromium recientes.');
        return;
    }
    try {
        outFolderHandle = await window.showDirectoryPicker({ mode: 'readwrite' });
        outFolderStatus.textContent = outFolderHandle.name;
        outFolderStatus.classList.add('connected');
        outFolderStatus.style.color = '';
        await saveFolderHandle('out', outFolderHandle);
        refreshProcessButtons();
    } catch (err) {
        if (err.name === 'AbortError') return;
        outFolderStatus.textContent = '❌ ' + (err.message || err.name || 'Error desconocido');
        outFolderStatus.style.color = '#ff6b6b';
        console.error('Error seleccionando carpeta de salida:', err);
    }
});

bgFolderText.addEventListener('click', async () => {
    if (!window.showDirectoryPicker) {
        bgFolderStatus.textContent = '❌ Navegador no soporta selección de carpetas';
        bgFolderStatus.style.color = '#ff6b6b';
        alert('Tu navegador no soporta selección de carpetas nativa (File System Access API). Usa Chrome, Edge o derivados de Chromium recientes.');
        return;
    }
    try {
        bgFolderHandle = await window.showDirectoryPicker({ mode: 'read' });
        bgFolderStatus.textContent = bgFolderHandle.name + ' (escaneando...)';
        bgFolderStatus.classList.add('connected');
        bgFolderStatus.style.color = '';
        await saveFolderHandle('bg', bgFolderHandle);
        // Mostrar spinner mientras escanea
        const scanStart = performance.now();
        await scanBackgroundsFolder();
        const elapsed = ((performance.now() - scanStart) / 1000).toFixed(2);
        const count = Object.keys(bgFileCache).length;
        bgFolderStatus.textContent = count > 0
            ? `${bgFolderHandle.name} ✓ (${count} SKUs, ${elapsed}s)`
            : `${bgFolderHandle.name} ⚠ sin fondos`;
        bgFolderStatus.style.color = count > 0 ? '#00ff88' : '#ffaa00';
        refreshProcessButtons();
    } catch (err) {
        if (err.name === 'AbortError') return;
        bgFolderStatus.textContent = '❌ ' + (err.message || err.name || 'Error desconocido');
        bgFolderStatus.style.color = '#ff6b6b';
        console.error('Error seleccionando carpeta de fondos:', err);
    }
});

// Auto-restaurar las rutas guardadas al iniciar
async function restoreFolderHandles() {
    const keys = [
        { name: 'reg', statusEl: regFolderStatus, setter: h => { regFolderHandle = h; } },
        { name: 'bg', statusEl: bgFolderStatus, setter: h => { bgFolderHandle = h; } },
        { name: 'out', statusEl: outFolderStatus, setter: h => { outFolderHandle = h; } }
    ];
    for (const k of keys) {
        const h = await verifyAndRestoreHandle(k.name);
        if (h) {
            k.setter(h);
            k.statusEl.textContent = h.name + ' ✓';
            k.statusEl.classList.add('connected');
        }
    }
    // Cargar progreso y galería si tenemos reg folder
    if (regFolderHandle) {
        await loadProgressFromFolder();
        renderGallery();
    }
    // Escanear fondos si tenemos bg folder
    if (bgFolderHandle) {
        await scanBackgroundsFolder();
        bgFolderStatus.textContent = `${bgFolderHandle.name} (${Object.keys(bgFileCache).length} SKUs)`;
    }
    refreshProcessButtons();
}

async function scanBackgroundsFolder() {
    bgFileCache = {};
    let scanned = 0;
    let errors = 0;
    try {
        for await (const entry of bgFolderHandle.values()) {
            if (entry.kind === 'directory') {
                const sku = entry.name;
                const skuDir = entry;
                const bgs = {};
                try {
                    for await (const f of skuDir.values()) {
                        if (f.kind === 'file') {
                            const name = f.name.toLowerCase();
                            if (name.endsWith('.png') || name.endsWith('.jpg') || name.endsWith('.jpeg') || name.endsWith('.webp')) {
                                if (name.includes('oscurecido')) {
                                    bgs.oscurecido = f;
                                } else if (name.includes('aclarado')) {
                                    bgs.aclarado = f;
                                } else if (name.includes('vivo') && !name.includes('oscurecido')) {
                                    bgs.vivo = f;
                                }
                            }
                        }
                    }
                } catch (err) {
                    console.warn(`No se pudo leer ${sku}:`, err);
                    errors++;
                }
                // Priorizar oscurecido, si no existe usar vivo, luego aclarado
                bgs.selected = bgs.oscurecido || bgs.vivo || bgs.aclarado || null;
                if (bgs.selected) {
                    bgFileCache[sku] = bgs;
                }
                scanned++;
            }
        }
        console.log(`Fondos escaneados: ${Object.keys(bgFileCache).length} SKUs (de ${scanned} carpetas, ${errors} errores)`);
    } catch (err) {
        console.error('Error escaneando fondos:', err);
    }
}

btnCheckComfyUI.addEventListener('click', async () => {
    const url = comfyUrlInput.value.trim();
    comfyStatus.textContent = 'Verificando...';
    comfyStatus.className = 'comfy-status';
    try {
        const res = await fetch(`${url}/system_stats`, { mode: 'cors' });
        if (res.ok) {
            const data = await res.json();
            comfyStatus.textContent = `🟢 Conectado (ComfyUI v${data.comfyui_version || '?'})`;
            comfyStatus.className = 'comfy-status online';
        } else {
            comfyStatus.textContent = `🔴 Error HTTP: ${res.status}`;
            comfyStatus.className = 'comfy-status offline';
        }
    } catch (err) {
        // Error típico: CORS bloqueado
        let msg = '🔴 No accesible';
        if (err.message && err.message.includes('Failed to fetch')) {
            msg = '🔴 Error CORS: habilita --enable-cors-header en ComfyUI (ver instrucciones)';
        } else if (err.message) {
            msg = `🔴 ${err.message}`;
        }
        comfyStatus.textContent = msg;
        comfyStatus.className = 'comfy-status offline';
        console.error('Error ComfyUI:', err);
    }
});

btnProcessNext.addEventListener('click', () => processNext());
btnProcessAll.addEventListener('click', () => processAll());
btnStopProcess.addEventListener('click', () => { shouldStop = true; });

async function loadProgressFromFolder() {
    if (!regFolderHandle) return;
    try {
        const fileHandle = await regFolderHandle.getFileHandle('progreso.json').catch(() => null);
        if (fileHandle) {
            const file = await fileHandle.getFile();
            const text = await file.text();
            progressData = JSON.parse(text);
            console.log('Progreso cargado:', progressData);
        } else {
            progressData = createEmptyProgress();
        }
    } catch (err) {
        console.warn('Error cargando progreso:', err);
        progressData = createEmptyProgress();
    }
}

function createEmptyProgress() {
    return {
        version: '1.0',
        createdAt: new Date().toISOString(),
        lastUpdated: new Date().toISOString(),
        currentIndex: 0,
        totalImages: 0,
        comfyUrl: comfyUrlInput.value,
        skus: {}
    };
}

async function saveProgressToFolder() {
    if (!regFolderHandle || !progressData) return;
    try {
        const fileHandle = await regFolderHandle.getFileHandle('progreso.json', { create: true });
        const writable = await fileHandle.createWritable();
        progressData.lastUpdated = new Date().toISOString();
        await writable.write(JSON.stringify(progressData, null, 2));
        await writable.close();
    } catch (err) {
        console.error('Error guardando progreso:', err);
    }
}

function buildTasksFromSkus() {
    const tasks = [];
    const db = loadSkuColorsDB();
    for (const product of allProductData) {
        if (product.images.length === 0) continue;
        const skuKey = product.name;
        if (!progressData.skus[skuKey]) {
            progressData.skus[skuKey] = {
                status: 'pending',
                vividColor: product.vividColor,
                darkenedColor: darkenColor(product.vividColor, parseInt(darkenSlider.value)),
                imageCount: product.images.length,
                completedCount: 0,
                images: {}
            };
        } else {
            progressData.skus[skuKey].vividColor = product.vividColor;
            progressData.skus[skuKey].darkenedColor = darkenColor(product.vividColor, parseInt(darkenSlider.value));
        }
        // Buscar el archivo de fondo para este SKU
        const bgEntry = bgFileCache[skuKey];
        const bgFile = bgEntry ? bgEntry.selected : null;
        for (const img of product.images) {
            const status = progressData.skus[skuKey].images[img.filename]?.status;
            tasks.push({
                sku: skuKey,
                filename: img.filename,
                file: img.file,
                color: progressData.skus[skuKey].darkenedColor,
                bgFile: bgFile,
                status: status || 'pending'
            });
        }
    }
    progressData.totalImages = tasks.length;
    return tasks;
}

function refreshProcessButtons() {
    const hasFolders = regFolderHandle && outFolderHandle && bgFolderHandle;
    const hasProducts = allProductData.length > 0;
    btnProcessNext.disabled = !(hasFolders && hasProducts && !isProcessing);
    btnProcessAll.disabled = !(hasFolders && hasProducts && !isProcessing);
}

async function processNext() {
    await processOne();
    refreshProcessButtons();
}

async function processAll() {
    isProcessing = true;
    shouldStop = false;
    btnStopProcess.classList.remove('hidden');
    refreshProcessButtons();
    while (!shouldStop) {
        const advanced = await processOne();
        if (!advanced) break;
    }
    isProcessing = false;
    btnStopProcess.classList.add('hidden');
    refreshProcessButtons();
}

async function processOne() {
    const tasks = buildTasksFromSkus();
    progressPanel.classList.remove('hidden');
    // Encontrar la siguiente tarea pendiente o con error
    const idx = tasks.findIndex(t => t.status !== 'completed' && t.status !== 'skipped');
    if (idx === -1) {
        progressCurrentSku.textContent = '? Todas las im�genes procesadas';
        progressCurrentImage.textContent = '';
        return false;
    }
    const task = tasks[idx];
    progressData.currentIndex = idx;
    updateProgressUI(tasks, idx, task);

    // Marcar como procesando
    progressData.skus[task.sku].images[task.filename] = {
        status: 'processing',
        startedAt: new Date().toISOString()
    };
    await saveProgressToFolder();
    renderGallery();

    try {
        const comfyBase = comfyUrlInput.value.trim();
        if (!task.bgFile) {
            throw new Error(`No hay fondo asignado para SKU ${task.sku}. Selecciona la carpeta de fondos.`);
        }
        // 0. Cargar template de workflow si no está
        if (!comfyWorkflowTemplate) {
            progressCurrentImage.textContent = 'Cargando workflow...';
            await loadComfyWorkflow();
        }
        // 1. Subir imagen del producto
        const productFilename = await uploadImageToComfyUI(task.file, comfyBase);
        // 2. Subir el archivo de fondo (de la carpeta colores-vivos)
        const bgFilename = await uploadImageToComfyUI(task.bgFile, comfyBase);
        // 3. Construir y enviar workflow (usando el template cargado del JSON)
        const wfResponse = await fetch(`${comfyBase}/prompt`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                prompt: buildWorkflow(productFilename, bgFilename, task.sku)
            })
        });
        if (!wfResponse.ok) throw new Error(`ComfyUI error: ${wfResponse.status}`);
        const wfData = await wfResponse.json();
        const promptId = wfData.prompt_id;
        // 4. Polling
        const resultFilename = await waitForResult(promptId, comfyBase);
        // 5. Descargar resultado
        const resultBlob = await downloadResult(resultFilename, 'output', comfyBase);
        // 6. Guardar en carpeta de salida
        const outPath = await saveResultToOutput(task.sku, task.filename, resultBlob);
        // OK
        progressData.skus[task.sku].images[task.filename] = {
            status: 'completed',
            startedAt: progressData.skus[task.sku].images[task.filename].startedAt,
            completedAt: new Date().toISOString(),
            promptId: promptId,
            outputPath: outPath,
            resultFilename: resultFilename,
            error: null
        };
        // Guardar blob URL para la galer�a
        compositionBlobs[`${task.sku}/${task.filename}`] = URL.createObjectURL(resultBlob);
    } catch (err) {
        console.error('Error procesando:', err);
        progressData.skus[task.sku].images[task.filename] = {
            status: 'error',
            error: err.message || String(err),
            completedAt: new Date().toISOString()
        };
    }
    await saveProgressToFolder();
    renderGallery();
    updateProgressUI(tasks, idx + 1, null);
    return true;
}

function updateProgressUI(tasks, currentIdx, currentTask) {
    const total = tasks.length;
    const done = tasks.filter(t => t.status === 'completed').length;
    const pct = total === 0 ? 0 : Math.round((done / total) * 100);
    progressBarFill.style.width = pct + '%';
    progressText.textContent = `${done}/${total} (${pct}%)`;
    if (currentTask) {
        progressCurrentSku.textContent = `SKU: ${currentTask.sku} (${currentIdx + 1}/${total})`;
        progressCurrentImage.textContent = `Imagen: ${currentTask.filename}`;
    } else if (currentIdx >= total) {
        progressCurrentSku.textContent = '? Procesamiento completo';
        progressCurrentImage.textContent = '';
    }
}

async function toUploadFile(fileLike) {
    if (!fileLike) {
        throw new Error('Archivo inválido para subir: valor vacío');
    }

    if (fileLike instanceof File) {
        return fileLike;
    }

    if (fileLike instanceof Blob) {
        return new File([fileLike], 'upload.png', { type: fileLike.type || 'image/png' });
    }

    if (typeof fileLike.getFile === 'function') {
        return await fileLike.getFile();
    }

    throw new Error('Archivo inválido para subir: se esperaba File, Blob o FileSystemFileHandle');
}

async function uploadImageToComfyUI(file, baseUrl) {
    const uploadFile = await toUploadFile(file);
    const form = new FormData();
    form.append('image', uploadFile, uploadFile.name || 'upload.png');
    form.append('type', 'input');
    form.append('overwrite', 'true');
    const res = await fetch(`${baseUrl}/upload/image`, { method: 'POST', body: form });
    if (!res.ok) {
        const detail = await res.text().catch(() => '');
        throw new Error(`Upload failed: ${res.status}${detail ? ` | ${detail}` : ''}`);
    }
    const data = await res.json();
    return data.name; // filename en el servidor de ComfyUI
}

function buildWorkflow(productFilename, bgFilename, skuPrefix = '') {
    // Clonar el template para no mutarlo
    const wf = JSON.parse(JSON.stringify(comfyWorkflowTemplate));

    // Reemplazar las imágenes en nodos LoadImage
    // Estrategia: el primer LoadImage = producto, el segundo = fondo
    const loadImageNodes = [];
    for (const nodeId in wf) {
        const node = wf[nodeId];
        if (node.class_type === 'LoadImage' || (node.class_type && node.class_type.includes('LoadImage'))) {
            loadImageNodes.push(nodeId);
        }
    }
    if (loadImageNodes.length >= 2) {
        wf[loadImageNodes[0]].inputs.image = productFilename;
        wf[loadImageNodes[1]].inputs.image = bgFilename;
    } else if (loadImageNodes.length === 1) {
        wf[loadImageNodes[0]].inputs.image = productFilename;
    }

    // Reemplazar filename_prefix en nodos SaveImage
    const ts = Date.now();
    const prefix = `Prod_${skuPrefix}_${ts}`;
    for (const nodeId in wf) {
        const node = wf[nodeId];
        if (node.class_type === 'SaveImage' || (node.class_type && node.class_type.includes('SaveImage'))) {
            node.inputs.filename_prefix = prefix;
        }
    }

    // Reemplazar noise_seed en RandomNoise (para variar resultados)
    for (const nodeId in wf) {
        const node = wf[nodeId];
        if (node.class_type === 'RandomNoise') {
            node.inputs.noise_seed = Math.floor(Math.random() * 1e15);
        }
    }

    return wf;
}

async function waitForResult(promptId, baseUrl) {
    const start = Date.now();
    const timeout = 300000; // 5 min
    while (Date.now() - start < timeout) {
        const res = await fetch(`${baseUrl}/history/${promptId}`);
        if (res.ok) {
            const data = await res.json();
            if (data[promptId]) {
                const outputs = data[promptId].outputs;
                if (outputs) {
                    for (const nodeId in outputs) {
                        const images = outputs[nodeId].images;
                        if (images && images.length > 0) {
                            return images[0].filename;
                        }
                    }
                }
            }
        }
        await new Promise(r => setTimeout(r, 1500));
    }
    throw new Error('Timeout esperando resultado de ComfyUI');
}

async function downloadResult(filename, type, baseUrl) {
    const res = await fetch(`${baseUrl}/view?filename=${encodeURIComponent(filename)}&type=${type}`);
    if (!res.ok) throw new Error(`Download failed: ${res.status}`);
    return await res.blob();
}

async function saveResultToOutput(sku, filename, blob) {
    if (!outFolderHandle) throw new Error('No hay carpeta de salida');
    const skuFolder = await outFolderHandle.getDirectoryHandle(sku, { create: true });
    const ext = filename.match(/\.[^.]+$/)?.[0] || '.png';
    const baseName = filename.replace(/\.[^.]+$/, '');
    const outFilename = `${baseName}_fondo${ext}`;
    const fileHandle = await skuFolder.getFileHandle(outFilename, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(blob);
    await writable.close();
    return `${sku}/${outFilename}`;
}

function renderGallery() {
    if (!progressData) {
        compositionGallery.innerHTML = '<p class="empty-gallery">Cargando...</p>';
        return;
    }
    const tasks = buildTasksFromSkus();
    if (tasks.length === 0) {
        compositionGallery.innerHTML = '<p class="empty-gallery">No hay im�genes para mostrar. Procesa primero el modo Clustering.</p>';
        return;
    }
    compositionGallery.innerHTML = '';
    for (const task of tasks) {
        const taskProgress = progressData?.skus?.[task.sku]?.images?.[task.filename] || null;
        const rawError = taskProgress && taskProgress.status === 'error' ? (taskProgress.error || 'Error desconocido') : '';
        const safeError = rawError
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
        const key = `${task.sku}/${task.filename}`;
        const resultUrl = compositionBlobs[key];
        const item = document.createElement('div');
        item.className = 'gallery-item';
        item.innerHTML = `
            <div class="gallery-pair">
                <div class="gallery-half">
                    <span class="gallery-half-label">Antes</span>
                    <img src="${URL.createObjectURL(task.file)}" alt="${task.filename}">
                </div>
                <div class="gallery-half">
                    <span class="gallery-half-label">Despu�s</span>
                    ${resultUrl ? `<img src="${resultUrl}" alt="resultado">` : '<span style="color:#666;font-size:0.7rem">Sin resultado</span>'}
                </div>
            </div>
            <div class="gallery-info">
                <div class="gallery-sku">${task.sku}</div>
                <div class="gallery-filename" title="${task.filename}">${task.filename}</div>
                <span class="gallery-status ${task.status}">${task.status === 'completed' ? 'OK Completado' : task.status === 'processing' ? 'Procesando' : task.status === 'error' ? 'Error' : task.status === 'skipped' ? 'Saltado' : 'Pendiente'}</span>
                ${safeError ? `<div class="gallery-error" title="${safeError}" style="margin-top:6px;font-size:0.72rem;color:#ff8f8f;line-height:1.2">${safeError}</div>` : ''}
            </div>
        `;
        compositionGallery.appendChild(item);
    }
}
