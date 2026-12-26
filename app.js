import { 
    auth, db, signInWithEmailAndPassword, createUserWithEmailAndPassword, 
    onAuthStateChanged, signOut, collection, addDoc, getDocs, doc, 
    updateDoc, deleteDoc, setDoc, getDoc 
} from "./firebase-config.js";

let currentUser = null;
let categories = [];
let movements = [];
let nextSalaryDate = "";

const todayLocal = new Date();
const year = todayLocal.getFullYear();
const month = String(todayLocal.getMonth() + 1).padStart(2, '0');
const day = String(todayLocal.getDate()).padStart(2, '0');
const todayStr = `${year}-${month}-${day}`;
const yearStartStr = `${year}-01-01`;

const expenseDateEl = document.getElementById('expense-date');
if (expenseDateEl) expenseDateEl.value = todayStr;

function isUserElena(user) {
    if (!user || !user.email) return false;
    return user.email.toLowerCase().includes("ele");
}

function getOwnerSlug(user) {
    return isUserElena(user) ? "elena" : "paolo";
}

function getYearlyCollectionName(dateStr, user) {
    const cleanDate = normalizeDateString(dateStr) || todayStr;
    const recYear = cleanDate.slice(0, 4) || String(year);
    return `movimenti_${recYear}_${getOwnerSlug(user)}`;
}

function resolveRecordOwner(data, user) {
    const possibleFields = [
        data.owner, data.utente, data.nome, data.account, data.user,
        data.userEmail, data.email, data.autore, data.creatoDa
    ];

    for (const val of possibleFields) {
        if (typeof val === "string") {
            const lower = val.toLowerCase().trim();
            if (lower.includes("ele")) return "elena";
            if (lower.includes("pao")) return "paolo";
        }
    }

    const recUserId = (data.userId || "").toString().trim();
    if (user && recUserId && recUserId === user.uid) {
        return getOwnerSlug(user);
    }

    return "paolo";
}

function normalizeDateString(rawDate) {
    if (!rawDate) return "";
    if (typeof rawDate === "string") {
        const trimmed = rawDate.trim();
        if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
            return trimmed.slice(0, 10);
        }
        const euMatch = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
        if (euMatch) {
            return `${euMatch[3]}-${euMatch[2]}-${euMatch[1]}`;
        }
        return trimmed;
    }
    if (rawDate && typeof rawDate.toDate === "function") {
        const d = rawDate.toDate();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
    return "";
}

function getSelectedMovementType() {
    const entrataEl = document.getElementById('type-entrata');
    return (entrataEl && entrataEl.checked) ? "entrata" : "uscita";
}

function updateMovementTypeColors() {
    const isEntrata = getSelectedMovementType() === "entrata";
    const pillUscita = document.getElementById('pill-uscita');
    const pillEntrata = document.getElementById('pill-entrata');
    const saveBtn = document.getElementById('save-movement-btn');

    if (pillUscita) pillUscita.classList.toggle('active-uscita', !isEntrata);
    if (pillEntrata) pillEntrata.classList.toggle('active-entrata', isEntrata);

    if (saveBtn) {
        saveBtn.classList.toggle('is-uscita', !isEntrata);
        saveBtn.classList.toggle('is-entrata', isEntrata);
    }
}

function setSelectedMovementType(type) {
    const uscitaEl = document.getElementById('type-uscita');
    const entrataEl = document.getElementById('type-entrata');
    if (type === "entrata" && entrataEl) {
        entrataEl.checked = true;
    } else if (uscitaEl) {
        uscitaEl.checked = true;
    }
    updateMovementTypeColors();
}

const radioUscitaEl = document.getElementById('type-uscita');
const radioEntrataEl = document.getElementById('type-entrata');
if (radioUscitaEl) radioUscitaEl.addEventListener('change', updateMovementTypeColors);
if (radioEntrataEl) radioEntrataEl.addEventListener('change', updateMovementTypeColors);
updateMovementTypeColors();

function getCategoryFieldKey() {
    return isUserElena(currentUser) ? "categorie_elena" : "categorie_paolo";
}

function notifyStoricoActiveUser() {
    const frame = document.getElementById('storico-frame');
    if (frame && frame.contentWindow && currentUser) {
        frame.contentWindow.postMessage({
            type: 'SET_ACTIVE_USER',
            email: currentUser.email || "",
            uid: currentUser.uid || ""
        }, '*');
    }
}

function refreshStoricoFrame() {
    const frame = document.getElementById('storico-frame');
    if (frame && frame.contentWindow && typeof frame.contentWindow.refreshStoricoData === 'function') {
        frame.contentWindow.refreshStoricoData();
    }
}

function showDashboardView() {
    document.getElementById('view-dashboard').classList.remove('hidden');
    document.getElementById('view-storico').classList.add('hidden');
    
    document.getElementById('nav-btn-dashboard').classList.add('active');
    document.getElementById('nav-btn-storico').classList.remove('active');
    
    checkPendingEditFromStorage();
    loadMovements();
}

function showStoricoView() {
    document.getElementById('view-dashboard').classList.add('hidden');
    document.getElementById('view-storico').classList.remove('hidden');
    
    document.getElementById('nav-btn-dashboard').classList.remove('active');
    document.getElementById('nav-btn-storico').classList.add('active');

    notifyStoricoActiveUser();
    refreshStoricoFrame();
}

document.getElementById('nav-btn-dashboard').addEventListener('click', showDashboardView);
document.getElementById('nav-btn-storico').addEventListener('click', showStoricoView);

window.addEventListener('message', (event) => {
    if (event.data) {
        if (event.data.type === 'EDIT_EXPENSE_FROM_HISTORY') {
            showDashboardView();
        } else if (event.data.type === 'LOGOUT_FROM_HISTORY') {
            signOut(auth);
        }
    }
});

function checkPendingEditFromStorage() {
    const editId = localStorage.getItem('edit_id');
    if (editId) {
        document.getElementById('edit-expense-id').value = editId;
        document.getElementById('edit-expense-collection').value = localStorage.getItem('edit_collection') || "";
        document.getElementById('expense-amount').value = localStorage.getItem('edit_amount');
        document.getElementById('expense-date').value = localStorage.getItem('edit_date');
        document.getElementById('expense-category').value = localStorage.getItem('edit_category');
        setSelectedMovementType(localStorage.getItem('edit_type') || "uscita");

        document.getElementById('form-expense-title').innerText = "Modifica";
        document.getElementById('cancel-edit-btn').classList.remove('hidden');

        localStorage.removeItem('edit_id');
        localStorage.removeItem('edit_collection');
        localStorage.removeItem('edit_amount');
        localStorage.removeItem('edit_date');
        localStorage.removeItem('edit_category');
        localStorage.removeItem('edit_type');
    }
}

onAuthStateChanged(auth, async (user) => {
    const authScreen = document.getElementById('auth-screen');
    const appScreen = document.getElementById('app-screen');

    if (user) {
        currentUser = user;
        if (authScreen) authScreen.classList.add('hidden');
        if (appScreen) appScreen.classList.remove('hidden');
        notifyStoricoActiveUser();
        await loadUserData();
        checkPendingEditFromStorage();
    } else {
        currentUser = null;
        if (authScreen) authScreen.classList.remove('hidden');
        if (appScreen) appScreen.classList.add('hidden');
    }
});

const loginForm = document.getElementById('login-form');
if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = document.getElementById('email').value.trim();
        const password = document.getElementById('password').value;

        try {
            await signInWithEmailAndPassword(auth, email, password);
        } catch (error) {
            try {
                await createUserWithEmailAndPassword(auth, email, password);
            } catch (err) {
                console.error("Errore autenticazione:", err);
                alert("Errore durante l'accesso: " + err.message);
            }
        }
    });
}

const logoutBtn = document.getElementById('logout-btn');
if (logoutBtn) {
    logoutBtn.addEventListener('click', () => signOut(auth));
}

async function loadUserData() {
    await loadConfigData();
    await loadMovements();
}

async function loadConfigData() {
    try {
        const userDocRef = doc(db, "config", currentUser.uid);
        let docSnap = await getDoc(userDocRef);

        if (!docSnap.exists() && !isUserElena(currentUser)) {
            const legacyDocRef = doc(db, "config", "impostazioni");
            const legacySnap = await getDoc(legacyDocRef);
            if (legacySnap.exists()) {
                await setDoc(userDocRef, legacySnap.data());
                docSnap = await getDoc(userDocRef);
            }
        }

        const catKey = getCategoryFieldKey();
        const legacyCatKey = "categorie";

        if (docSnap.exists()) {
            const data = docSnap.data();
            nextSalaryDate = data.dataProssimoStipendio || "";

            const salaryDateInput = document.getElementById('salary-date');
            if (salaryDateInput) salaryDateInput.value = nextSalaryDate;

            const rawCategories = data[catKey] || data[legacyCatKey] || [];
            categories = Array.from(new Set(rawCategories.map(c => formatCategoryName(c)).filter(Boolean)))
                .sort((a, b) => a.localeCompare(b, 'it', { sensitivity: 'base' }));
        } else {
            nextSalaryDate = "";
            categories = [];
        }

        setupCategoryAutocomplete();
    } catch (e) {
        console.error("Errore caricamento impostazioni:", e);
    }
}

const salaryDateEl = document.getElementById('salary-date');
if (salaryDateEl) {
    salaryDateEl.addEventListener('change', async () => {
        nextSalaryDate = salaryDateEl.value;
        const docRef = doc(db, "config", currentUser.uid);
        const docSnap = await getDoc(docRef);
        const currentData = docSnap.exists() ? docSnap.data() : {};
        currentData.dataProssimoStipendio = nextSalaryDate;
        await setDoc(docRef, currentData);
        calculateDashboard();
    });
}

function formatCategoryName(str) {
    if (!str) return "";
    str = str.trim();
    const words = str.split(/\s+/);
    if (words.length === 0) return "";
    const firstWord = words[0];
    words[0] = firstWord.charAt(0).toUpperCase() + firstWord.slice(1).toLowerCase();
    return words.join(" ");
}

function formatDateToEu(dateStr) {
    if (!dateStr) return "";
    const parts = dateStr.split('-');
    if (parts.length === 3) {
        return `${parts[2]}/${parts[1]}/${parts[0]}`;
    }
    return dateStr;
}

function setupCategoryAutocomplete() {
    const input = document.getElementById('expense-category');
    const dropdown = document.getElementById('category-dropdown');
    if (!input || !dropdown) return;

    function renderDropdown(filteredList) {
        dropdown.innerHTML = '';
        if (filteredList.length === 0) {
            dropdown.classList.add('hidden');
            return;
        }
        filteredList.forEach(cat => {
            const item = document.createElement('div');
            item.className = 'category-suggestion-item';
            item.innerText = cat;
            item.onclick = () => {
                input.value = cat;
                dropdown.classList.add('hidden');
            };
            dropdown.appendChild(item);
        });
        dropdown.classList.remove('hidden');
    }

    input.addEventListener('focus', () => {
        renderDropdown(categories);
    });

    input.addEventListener('input', (e) => {
        const val = e.target.value.toLowerCase();
        const filtered = categories.filter(c => c.toLowerCase().includes(val));
        renderDropdown(filtered);
    });

    document.addEventListener('click', (e) => {
        if (!input.contains(e.target) && !dropdown.contains(e.target)) {
            dropdown.classList.add('hidden');
        }
    });
}

const deleteCategoryBtn = document.getElementById('delete-category-btn');
if (deleteCategoryBtn) {
    deleteCategoryBtn.addEventListener('click', async () => {
        const inputVal = document.getElementById('expense-category').value.trim();
        if (!inputVal) {
            alert("Scrivi o seleziona nel campo categoria il nome della categoria da eliminare.");
            return;
        }

        const targetCat = formatCategoryName(inputVal);
        const index = categories.indexOf(targetCat);

        if (index > -1) {
            if (confirm(`Vuoi davvero eliminare la categoria "${targetCat}"?`)) {
                categories.splice(index, 1);
                await saveCategoriesToFirebase();
                document.getElementById('expense-category').value = '';
                alert(`Categoria "${targetCat}" eliminata con successo.`);
            }
        } else {
            alert(`La categoria "${targetCat}" non è presente nell'elenco.`);
        }
    });
}

async function saveCategoriesToFirebase() {
    const docRef = doc(db, "config", currentUser.uid);
    const docSnap = await getDoc(docRef);
    const currentData = docSnap.exists() ? docSnap.data() : {};
    currentData[getCategoryFieldKey()] = categories;
    await setDoc(docRef, currentData);
}

async function saveMovementRecord({ id = "", sourceCollection = "", amount, date, rawCategory, type = "uscita" }) {
    if (!currentUser) {
        alert("Devi effettuare l'accesso per salvare un movimento.");
        return;
    }

    const parsedAmount = parseFloat((amount || 0).toString().replace(',', '.')) || 0;
    const cleanDate = normalizeDateString(date) || todayStr;
    const formattedCategory = formatCategoryName(rawCategory);
    const movementType = type === "entrata" ? "entrata" : "uscita";

    if (!formattedCategory) {
        alert("Specifica una categoria valida.");
        return;
    }

    if (!categories.includes(formattedCategory)) {
        categories.push(formattedCategory);
        categories.sort((a, b) => a.localeCompare(b, 'it', { sensitivity: 'base' }));
        await saveCategoriesToFirebase();
    }

    const isElena = isUserElena(currentUser);
    const ownerName = getOwnerSlug(currentUser);
    const targetCollection = getYearlyCollectionName(cleanDate, currentUser);

    const payload = {
        importo: parsedAmount,
        data: cleanDate,
        categoria: formattedCategory,
        tipo: movementType,
        userId: currentUser.uid,
        owner: ownerName,
        utente: isElena ? "Elena" : "Paolo",
        timestamp: new Date()
    };

    if (id && sourceCollection) {
        if (sourceCollection === targetCollection) {
            await updateDoc(doc(db, targetCollection, id), payload);
        } else {
            await deleteDoc(doc(db, sourceCollection, id));
            await addDoc(collection(db, targetCollection), payload);
        }
    } else {
        await addDoc(collection(db, targetCollection), payload);
    }

    resetForm();
    await loadMovements();
    refreshStoricoFrame();
}

function normalizeMatchText(str) {
    return (str || "")
        .toLowerCase()
        .replace(/[^a-z0-9àèéìòù]+/gi, " ")
        .trim();
}

function matchStoreToExistingCategory(storeName, existingCategories) {
    const cleanStore = normalizeMatchText(storeName);
    if (!cleanStore) return formatCategoryName(storeName);

    const storeTokens = cleanStore.split(/\s+/).filter(t => t.length >= 3);
    let bestCat = "";
    let bestScore = 0;

    for (const cat of existingCategories) {
        const cleanCat = normalizeMatchText(cat);
        if (!cleanCat) continue;

        let score = 0;
        if (cleanStore.includes(cleanCat) || cleanCat.includes(cleanStore)) {
            score += 10 + cleanCat.length;
        }

        const catTokens = cleanCat.split(/\s+/).filter(t => t.length >= 3);
        for (const token of catTokens) {
            if (cleanStore.includes(token)) {
                score += 5 + token.length;
            }
        }
        for (const sToken of storeTokens) {
            if (cleanCat.includes(sToken)) {
                score += 4 + sToken.length;
            }
        }

        if (score > bestScore) {
            bestScore = score;
            bestCat = cat;
        }
    }

    return bestScore > 0 ? bestCat : formatCategoryName(storeName);
}

function parseReceiptOcrText(rawText) {
    const lines = (rawText || "")
        .split(/\r?\n/)
        .map(l => l.trim())
        .filter(Boolean);

    let storeCandidate = "";
    for (const line of lines.slice(0, 6)) {
        const lower = line.toLowerCase();
        if (
            lower.includes("p.iva") || lower.includes("partita iva") || lower.includes("cf ") ||
            lower.includes("cod. fisc") || lower.includes("scontrino") || lower.includes("ricevuta") ||
            lower.includes("tel") || lower.includes("via ") || lower.includes("piazza ") ||
            /^\d{2}[\/\-]\d{2}[\/\-]\d{2,4}/.test(lower)
        ) {
            continue;
        }
        const cleaned = line.replace(/[^a-zA-ZàèéìòùÀÈÉÌÒÙ\s'&.-]/g, " ").replace(/\s+/g, " ").trim();
        if (cleaned.length >= 3) {
            storeCandidate = cleaned;
            break;
        }
    }

    const totalKeywords = [
        "totale", "tot.", "da pagare", "importo dovuto", "totale euro",
        "bancomat", "carta", "pos", "contanti", "pagato"
    ];

    let totalAmount = 0;
    let foundKeywordTotal = false;

    for (let i = lines.length - 1; i >= 0; i--) {
        const line = lines[i];
        const lower = line.toLowerCase();
        const matches = [...line.matchAll(/\d{1,5}[.,]\d{2}\b/g)];
        if (matches.length === 0) continue;

        const val = parseFloat(matches[matches.length - 1][0].replace(',', '.')) || 0;
        if (val <= 0) continue;

        if (totalKeywords.some(k => lower.includes(k))) {
            totalAmount = val;
            foundKeywordTotal = true;
            break;
        }
    }

    if (!foundKeywordTotal) {
        const allAmounts = [];
        for (const line of lines) {
            const matches = [...line.matchAll(/\d{1,5}[.,]\d{2}\b/g)];
            for (const m of matches) {
                const val = parseFloat(m[0].replace(',', '.')) || 0;
                if (val > 0) allAmounts.push(val);
            }
        }
        if (allAmounts.length > 0) {
            totalAmount = Math.max(...allAmounts);
        }
    }

    return {
        storeName: storeCandidate,
        amount: totalAmount
    };
}

function setupReceiptPhotoRecognition() {
    const photoBtn = document.getElementById('photo-expense-btn');
    const fileInput = document.getElementById('receipt-photo-input');
    const statusEl = document.getElementById('voice-status');
    if (!photoBtn || !fileInput || !statusEl) return;

    photoBtn.addEventListener('click', () => {
        if (!currentUser) {
            alert("Effettua prima l'accesso.");
            return;
        }
        alert("Ricorda di piegare lo scontrino in modo che si vedano solo il nome del negozio e l'importo totale.");
        fileInput.value = "";
        fileInput.click();
    });

    fileInput.addEventListener('change', async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;

        if (typeof window.Tesseract === "undefined") {
            statusEl.classList.remove('hidden');
            statusEl.style.color = '#dc3545';
            statusEl.innerText = "Lettore foto (Tesseract) non disponibile.";
            return;
        }

        photoBtn.disabled = true;
        statusEl.classList.remove('hidden');
        statusEl.style.color = '#d97706';
        statusEl.innerText = "Lettura foto in corso (scontrino piegato su negozio e totale)...";

        try {
            const result = await window.Tesseract.recognize(file, 'ita', {
                logger: (m) => {
                    if (m.status === 'recognizing text' && typeof m.progress === 'number') {
                        const pct = Math.round(m.progress * 100);
                        statusEl.innerText = `Lettura foto scontrino: ${pct}%...`;
                    }
                }
            });

            const text = result?.data?.text || "";
            const parsed = parseReceiptOcrText(text);

            if (parsed.amount > 0) {
                document.getElementById('expense-amount').value = parsed.amount.toFixed(2);
            }

            const matchedCategory = matchStoreToExistingCategory(parsed.storeName, categories);
            if (matchedCategory) {
                document.getElementById('expense-category').value = matchedCategory;
            }

            statusEl.style.color = '#28a745';
            const negozioMsg = parsed.storeName ? `Negozio: "${parsed.storeName}" → Categoria: "${matchedCategory || "-"}"` : "Negozio non rilevato";
            const importoMsg = parsed.amount > 0 ? `Totale: € ${parsed.amount.toFixed(2)}` : "Totale non rilevato (inseriscilo a mano)";
            statusEl.innerText = `${negozioMsg} | ${importoMsg}. Controlla e premi Salva.`;
        } catch (err) {
            console.error("Errore OCR scontrino:", err);
            statusEl.style.color = '#dc3545';
            statusEl.innerText = "Errore durante la lettura della foto. Riprova con uno scatto più nitido.";
        } finally {
            photoBtn.disabled = false;
        }
    });
}

setupReceiptPhotoRecognition();

function parseVoiceExpenseTranscript(transcript) {
    if (!transcript) return null;

    let text = transcript
        .toLowerCase()
        .replace(/\beuro\b|\beuri\b/gi, " ")
        .replace(/\bpiù\b|\bpiu\b/gi, " ")
        .replace(/\s+/g, " ")
        .trim();

    text = text.replace(/(\d+)\s+e\s+(\d{1,2})\b/g, "$1.$2");

    const numberMatches = [...text.matchAll(/\d+(?:[.,]\d+)?/g)];
    if (numberMatches.length === 0) return null;

    let amount = 0;
    if (numberMatches.length > 1) {
        amount = numberMatches.reduce((acc, m) => acc + (parseFloat(m[0].replace(',', '.')) || 0), 0);
    } else {
        amount = parseFloat(numberMatches[0][0].replace(',', '.')) || 0;
    }

    if (amount <= 0) return null;

    const categoryPart = text
        .replace(/\d+(?:[.,]\d+)?/g, " ")
        .replace(/\be\b/gi, " ")
        .replace(/\s+/g, " ")
        .trim();

    if (!categoryPart) return null;

    return { amount, category: formatCategoryName(categoryPart) };
}

function setupVoiceExpenseRecognition() {
    const voiceBtn = document.getElementById('voice-expense-btn');
    const statusEl = document.getElementById('voice-status');
    if (!voiceBtn || !statusEl) return;

    const SpeechRecognitionAPI = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognitionAPI) {
        voiceBtn.addEventListener('click', () => {
            statusEl.classList.remove('hidden');
            statusEl.style.color = '#dc3545';
            statusEl.innerText = "Il riconoscimento vocale non è supportato su questo browser.";
        });
        return;
    }

    const recognition = new SpeechRecognitionAPI();
    recognition.lang = 'it-IT';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    let isListening = false;

    voiceBtn.addEventListener('click', () => {
        if (!currentUser) {
            alert("Effettua prima l'accesso.");
            return;
        }
        if (isListening) {
            recognition.stop();
            return;
        }
        try {
            recognition.start();
        } catch (err) {
            console.error("Errore avvio riconoscimento vocale:", err);
        }
    });

    recognition.onstart = () => {
        isListening = true;
        voiceBtn.classList.add('listening');
        voiceBtn.innerHTML = "⏹️<br>Stop";
        statusEl.classList.remove('hidden');
        statusEl.style.color = '#3b5998';
        statusEl.innerText = 'Di\' ad esempio: "1.20 Caffè" oppure "8 euro Action"...';
    };

    recognition.onresult = async (event) => {
        const transcript = event.results[0][0].transcript || "";
        statusEl.style.color = '#3b5998';
        statusEl.innerText = `Riconosciuto: "${transcript}"`;

        const parsed = parseVoiceExpenseTranscript(transcript);
        if (!parsed) {
            statusEl.style.color = '#dc3545';
            statusEl.innerText = `Non sono riuscito a capire importo e categoria da "${transcript}". Riprova.`;
            return;
        }

        const selectedType = getSelectedMovementType();
        document.getElementById('expense-amount').value = parsed.amount.toFixed(2);
        document.getElementById('expense-date').value = todayStr;
        document.getElementById('expense-category').value = parsed.category;

        try {
            await saveMovementRecord({
                id: "",
                sourceCollection: "",
                amount: parsed.amount,
                date: todayStr,
                rawCategory: parsed.category,
                type: selectedType
            });
            const ownerLabel = isUserElena(currentUser) ? "Elena" : "Paolo";
            statusEl.style.color = '#28a745';
            statusEl.innerText = `Salvata ${selectedType} di € ${parsed.amount.toFixed(2)} (${parsed.category}) per ${ownerLabel}!`;
        } catch (err) {
            console.error("Errore salvataggio vocale:", err);
            statusEl.style.color = '#dc3545';
            statusEl.innerText = "Errore durante il salvataggio vocale.";
        }
    };

    recognition.onerror = (event) => {
        console.error("Errore SpeechRecognition:", event.error);
        statusEl.classList.remove('hidden');
        statusEl.style.color = '#dc3545';
        if (event.error === 'not-allowed') {
            statusEl.innerText = "Permesso microfono negato. Controlla le impostazioni del browser.";
        } else if (event.error === 'no-speech') {
            statusEl.innerText = "Non ho sentito nulla, riprova.";
        } else {
            statusEl.innerText = "Errore riconoscimento vocale: " + event.error;
        }
    };

    recognition.onend = () => {
        isListening = false;
        voiceBtn.classList.remove('listening');
        voiceBtn.innerHTML = "🎤<br>Voce";
    };
}

setupVoiceExpenseRecognition();

async function fetchCollectionMovements(collectionName, defaultType, ownerFallback) {
    const results = [];
    try {
        const snap = await getDocs(collection(db, collectionName));
        snap.forEach((docSnap) => {
            const data = docSnap.data();
            const rawTipo = (data.tipo || data.type || defaultType || "uscita").toString().toLowerCase();
            const tipo = rawTipo.includes("entr") ? "entrata" : "uscita";
            results.push({
                id: docSnap.id,
                collectionName,
                amount: parseFloat((data.importo || data.amount || 0).toString().replace(',', '.')) || 0,
                date: normalizeDateString(data.data || data.date || ""),
                category: data.categoria || data.category || (tipo === "entrata" ? "Entrata" : "Spesa"),
                type: tipo,
                owner: resolveRecordOwner(data, currentUser) || ownerFallback
            });
        });
    } catch (e) {
        // Ignora collezioni annuali non ancora create su Firestore
    }
    return results;
}

async function loadMovements() {
    try {
        const ownerSlug = getOwnerSlug(currentUser);
        const collectionsToRead = [
            { name: `movimenti_${year - 1}_${ownerSlug}`, type: "uscita" },
            { name: `movimenti_${year}_${ownerSlug}`, type: "uscita" },
            { name: `movimenti_${year + 1}_${ownerSlug}`, type: "uscita" },
            { name: "spese", type: "uscita" },
            { name: "entrate", type: "entrata" }
        ];

        const batches = await Promise.all(
            collectionsToRead.map(c => fetchCollectionMovements(c.name, c.type, ownerSlug))
        );

        const merged = [];
        const seen = new Set();

        batches.flat().forEach(item => {
            const belongsToUser = item.owner === ownerSlug;
            if (!belongsToUser) return;
            const key = `${item.collectionName}:${item.id}`;
            if (seen.has(key)) return;
            seen.add(key);
            merged.push(item);
        });

        movements = merged;
        renderTodayMovements();
        calculateDashboard();
    } catch (e) {
        console.error("Errore caricamento movimenti:", e);
    }
}

function renderTodayMovements() {
    const list = document.getElementById('recent-expenses-list');
    if (!list) return;
    list.innerHTML = '';

    const todayItems = movements.filter(m => m.date === todayStr);

    if (todayItems.length === 0) {
        list.innerHTML = '<div style="font-size: 12px; color: #888; text-align: center; padding: 10px;">Nessun movimento registrato oggi.</div>';
        return;
    }

    todayItems.forEach(item => {
        const dateEu = formatDateToEu(item.date);
        const amountClass = item.type === "entrata" ? "amount-entrata" : "amount-uscita";
        const sign = item.type === "entrata" ? "+" : "-";
        list.innerHTML += `
            <div class="expense-item">
                <div class="item-info">
                    <span class="item-title">${item.category}</span>
                    <span class="item-sub">${dateEu}</span>
                </div>
                <div class="item-actions">
                    <strong class="${amountClass}" style="margin-right:8px;">${sign} € ${item.amount.toFixed(2)}</strong>
                    <button class="btn-edit" onclick="editMovement('${item.id}', '${item.collectionName}')">✏️</button>
                    <button class="btn-danger" onclick="deleteMovement('${item.id}', '${item.collectionName}')">🗑️</button>
                </div>
            </div>
        `;
    });
}

const expenseForm = document.getElementById('expense-form');
if (expenseForm) {
    expenseForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const id = document.getElementById('edit-expense-id').value;
        const sourceCollection = document.getElementById('edit-expense-collection').value;
        const amountInput = document.getElementById('expense-amount').value;
        const date = document.getElementById('expense-date').value;
        const rawCategory = document.getElementById('expense-category').value.trim();
        const type = getSelectedMovementType();

        await saveMovementRecord({
            id,
            sourceCollection,
            amount: amountInput,
            date,
            rawCategory,
            type
        });
    });
}

window.editMovement = (id, collectionName) => {
    const item = movements.find(m => m.id === id && m.collectionName === collectionName);
    if (!item) return;

    document.getElementById('edit-expense-id').value = item.id;
    document.getElementById('edit-expense-collection').value = item.collectionName;
    document.getElementById('expense-amount').value = item.amount;
    document.getElementById('expense-date').value = item.date;
    document.getElementById('expense-category').value = item.category;
    setSelectedMovementType(item.type);

    document.getElementById('form-expense-title').innerText = "Modifica";
    document.getElementById('cancel-edit-btn').classList.remove('hidden');
};

const cancelEditBtn = document.getElementById('cancel-edit-btn');
if (cancelEditBtn) {
    cancelEditBtn.addEventListener('click', resetForm);
}

function resetForm() {
    document.getElementById('edit-expense-id').value = '';
    document.getElementById('edit-expense-collection').value = '';
    document.getElementById('expense-form').reset();
    document.getElementById('expense-date').value = todayStr;
    setSelectedMovementType("uscita");

    document.getElementById('form-expense-title').innerText = "Aggiungi Nuova";
    document.getElementById('cancel-edit-btn').classList.add('hidden');
}

window.deleteMovement = async (id, collectionName) => {
    if (confirm("Vuoi cancellare questo movimento?")) {
        await deleteDoc(doc(db, collectionName, id));
        await loadMovements();
        refreshStoricoFrame();
    }
};

function isDateInYearToDate(dateStr) {
    if (!dateStr) return false;
    return dateStr >= yearStartStr && dateStr <= todayStr;
}

function calculateDashboard() {
    const spentToday = movements
        .filter(m => m.date === todayStr && m.type === "uscita")
        .reduce((sum, m) => sum + m.amount, 0);
    document.getElementById('spent-today').innerText = `€ ${spentToday.toFixed(2)}`;

    let diffDays = 0;
    if (nextSalaryDate) {
        const nextSalaryParts = nextSalaryDate.split('-');
        if (nextSalaryParts.length === 3) {
            const nextSalary = new Date(parseInt(nextSalaryParts[0]), parseInt(nextSalaryParts[1]) - 1, parseInt(nextSalaryParts[2]));
            nextSalary.setHours(0, 0, 0, 0);

            const todayDateObj = new Date(year, parseInt(month) - 1, parseInt(day));
            todayDateObj.setHours(0, 0, 0, 0);

            const diffTime = nextSalary - todayDateObj;
            diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        }
    }

    const daysLeftDisplay = diffDays > 0 ? diffDays : 0;
    document.getElementById('days-left').innerText = String(daysLeftDisplay);

    const ytdItems = movements.filter(m => isDateInYearToDate(m.date));
    const totalIncomeYtd = ytdItems
        .filter(m => m.type === "entrata")
        .reduce((sum, m) => sum + m.amount, 0);
    const totalExpensesYtd = ytdItems
        .filter(m => m.type === "uscita")
        .reduce((sum, m) => sum + m.amount, 0);

    const residue = totalIncomeYtd - totalExpensesYtd;
    document.getElementById('salary-residue').innerText = `€ ${residue.toFixed(2)}`;

    const divisorDays = daysLeftDisplay > 0 ? daysLeftDisplay : 1;
    const dailyBudget = residue > 0 ? (residue / divisorDays) : 0;
    document.getElementById('daily-budget').innerText = `€ ${dailyBudget.toFixed(2)}`;
}

if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('sw.js')
            .then((reg) => console.log('Service Worker registrato con successo!', reg.scope))
            .catch((err) => console.log('Registrazione Service Worker fallita:', err));
    });
}
