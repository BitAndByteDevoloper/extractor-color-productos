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

const DB_NAME = 'ColorExtractorDB';
const DB_VERSION = 1;
const STORE_NAME = 'images';

function openDB() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e) => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                db.createObjectStore(STORE_NAME, { keyPath: 'id', autoIncrement: true });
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
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).clear();
    return new Promise((resolve) => { tx.oncomplete = resolve; });
}

btnClearCache.addEventListener('click', async () => {
    await clearDB();
    allProductData = [];
    productsGrid.innerHTML = '';
    btnDownloadAll.classList.add('disabled');
    btnDownloadAll.disabled = true;
    folderBtnText.textContent = 'Seleccionar carpeta de imágenes';
    folderStatus.textContent = 'Caché limpiado. Selecciona una carpeta.';
    btnClearCache.classList.add('hidden');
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
    const files = Array.from(e.target.files).filter(f =>
        /\.(png|jpe?g|webp|bmp|gif)$/i.test(f.name)
    );

    if (files.length === 0) {
        folderStatus.textContent = 'No se encontraron imágenes';
        return;
    }

    try {
        await saveFilesToDB(files);
    } catch (err) {
        console.warn('No se pudo guardar en IndexedDB:', err);
    }

    await processFiles(files);
});

async function processFiles(files) {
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

    for (let i = 0; i < entries.length; i++) {
        const [folderName, folderFiles] = entries[i];
        loadingDetail.textContent = `Procesando ${folderName} (${i + 1}/${entries.length})...`;

        const productData = {
            name: folderName,
            images: [],
            vividColor: null
        };

        for (const file of folderFiles) {
            try {
                const clusters = await extractImageClusters(file, threshold, kValue);
                const bestCluster = selectBestClusterFromImage(clusters);
                const colorData = bestCluster ? bestCluster.color : { r: 128, g: 128, b: 128 };
                productData.images.push({
                    filename: file.name,
                    file: file,
                    originalColor: colorData,
                    clusters: clusters,
                    selectedClusterIndex: bestCluster ? clusters.indexOf(bestCluster) : 0,
                    url: URL.createObjectURL(file)
                });
            } catch (err) {
                console.warn(`Error procesando ${file.name}:`, err);
            }
        }

        if (productData.images.length > 0) {
            productData.vividColor = getMostVividColor(productData.images);
            allProductData.push(productData);
        }
    }

    loadingSection.classList.add('hidden');
    renderProducts();
    updateDarkPanel();
    btnDownloadAll.classList.remove('disabled');
    btnDownloadAll.disabled = false;
    btnClearCache.classList.remove('hidden');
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
            await processFiles(files);
        }
    } catch (err) {
        console.warn('No se pudieron cargar datos guardados:', err);
    }
})();
