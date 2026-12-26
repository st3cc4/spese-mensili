import { 
    auth, db, signInWithEmailAndPassword, createUserWithEmailAndPassword, 
    onAuthStateChanged, signOut, collection, addDoc, getDocs, doc, 
    updateDoc, deleteDoc, setDoc, getDoc 
} from "./firebase-config.js";

let currentUser = null;
let categories = [];
let incomeCategories = [];
let expenses = [];
let incomes = [];
let nextSalaryDate = "";

const todayLocal = new Date();
const year = todayLocal.getFullYear();
const month = String(todayLocal.getMonth() + 1).padStart(2, '0');
const day = String(todayLocal.getDate()).padStart(2, '0');
const todayStr = `${year}-${month}-${day}`;
const yearStartStr = `${year}-01-01`;

const expenseDateEl = document.getElementById('expense-date');
if (expenseDateEl) expenseDateEl.value = todayStr;

const incomeDateEl = document.getElementById('income-date');
if (incomeDateEl) incomeDateEl.value = todayStr;

function isUserElena(user) {
    if (!user || !user.email) return false;
    return user.email.toLowerCase().includes("ele");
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
        return isUserElena(user) ? "elena" : "paolo";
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

function getCategoryFieldKey() {
    return isUserElena(currentUser) ? "categorie_elena" : "categorie_paolo";
}

function getIncomeCategoryFieldKey() {
    return isUserElena(currentUser) ? "categorie_entrate_elena" : "categorie_entrate_paolo";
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
    
    const btnDash = document.getElementById('nav-btn-dashboard');
    const btnStorico = document.getElementById('nav-btn-storico');
    btnDash.style.color = '#3b5998';
    btnStorico.style.color = '#666';
    
    checkPendingEditFromStorage();
    loadExpensesAndIncomes();
}

function showStoricoView() {
    document.getElementById('view-dashboard').classList.add('hidden');
    document.getElementById('view-storico').classList.remove('hidden');
    
    const btnDash = document.getElementById('nav-btn-dashboard');
    const btnStorico = document.getElementById('nav-btn-storico');
    btnDash.style.color = '#666';
    btnStorico.style.color = '#3b5998';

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
        document.getElementById('expense-amount').value = localStorage.getItem('edit_amount');
        document.getElementById('expense-date').value = localStorage.getItem('edit_date');
        document.getElementById('expense-category').value = localStorage.getItem('edit_category');

        document.getElementById('form-expense-title').innerText = "Modifica Spesa Storico";
        document.getElementById('cancel-edit-btn').classList.remove('hidden');

        localStorage.removeItem('edit_id');
        localStorage.removeItem('edit_amount');
        localStorage.removeItem('edit_date');
        localStorage.removeItem('edit_category');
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
    await loadExpensesAndIncomes();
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
        const incCatKey = getIncomeCategoryFieldKey();
        const legacyCatKey = "categorie";

        if (docSnap.exists()) {
            const data = docSnap.data();
            nextSalaryDate = data.dataProssimoStipendio || "";

            const salaryDateInput = document.getElementById('salary-date');
            if (salaryDateInput) salaryDateInput.value = nextSalaryDate;

            const rawCategories = data[catKey] || data[legacyCatKey] || [];
            categories = Array.from(new Set(rawCategories.map(c => formatCategoryName(c)).filter(Boolean)))
                .sort((a, b) => a.localeCompare(b, 'it', { sensitivity: 'base' }));

            const rawIncCats = data[incCatKey] || ["Stipendio", "Extra", "Rimborso"];
            incomeCategories = Array.from(new Set(rawIncCats.map(c => formatCategoryName(c)).filter(Boolean)))
                .sort((a, b) => a.localeCompare(b, 'it', { sensitivity: 'base' }));
        } else {
            nextSalaryDate = "";
            categories = [];
            incomeCategories = ["Stipendio", "Extra", "Rimborso"];
        }

        setupCategoryAutocomplete('expense-category', 'category-dropdown', () => categories);
        setupCategoryAutocomplete('income-category', 'income-category-dropdown', () => incomeCategories);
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

// Pop-up Nuova Entrata (pulsante "+")
const incomeModal = document.getElementById('income-modal');
const openIncomeModalBtn = document.getElementById('open-income-modal');
const closeIncomeModalBtn = document.getElementById('close-income-modal');
const incomeForm = document.getElementById('income-form');

if (openIncomeModalBtn && incomeModal) {
    openIncomeModalBtn.addEventListener('click', () => {
        document.getElementById('income-amount').value = "";
        document.getElementById('income-date').value = todayStr;
        document.getElementById('income-category').value = "";
        incomeModal.classList.remove('hidden');
        document.getElementById('income-amount').focus();
    });
}

if (closeIncomeModalBtn && incomeModal) {
    closeIncomeModalBtn.addEventListener('click', () => {
        incomeModal.classList.add('hidden');
    });
}

if (incomeForm) {
    incomeForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!currentUser) {
            alert("Devi effettuare l'accesso per salvare un'entrata.");
            return;
        }

        const amountRaw = document.getElementById('income-amount').value.trim().replace(',', '.');
        const amount = parseFloat(amountRaw) || 0;
        const date = normalizeDateString(document.getElementById('income-date').value) || todayStr;
        const rawCategory = document.getElementById('income-category').value.trim();

        if (amount <= 0) {
            alert("Inserisci un importo valido maggiore di zero.");
            return;
        }

        const formattedCategory = formatCategoryName(rawCategory);
        if (!formattedCategory) {
            alert("Inserisci o seleziona una categoria per l'entrata.");
            return;
        }

        if (!incomeCategories.includes(formattedCategory)) {
            incomeCategories.push(formattedCategory);
            incomeCategories.sort((a, b) => a.localeCompare(b, 'it', { sensitivity: 'base' }));
            const docRef = doc(db, "config", currentUser.uid);
            const docSnap = await getDoc(docRef);
            const currentData = docSnap.exists() ? docSnap.data() : {};
            currentData[getIncomeCategoryFieldKey()] = incomeCategories;
            await setDoc(docRef, currentData);
        }

        const isElena = isUserElena(currentUser);
        const ownerName = isElena ? "elena" : "paolo";

        await addDoc(collection(db, "entrate"), {
            importo: amount,
            data: date,
            categoria: formattedCategory,
            userId: currentUser.uid,
            owner: ownerName,
            utente: isElena ? "Elena" : "Paolo",
            timestamp: new Date()
        });

        incomeModal.classList.add('hidden');
        await loadExpensesAndIncomes();
        refreshStoricoFrame();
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

function setupCategoryAutocomplete(inputId, dropdownId, getListFn) {
    const input = document.getElementById(inputId);
    const dropdown = document.getElementById(dropdownId);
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
        renderDropdown(getListFn());
    });

    input.addEventListener('input', (e) => {
        const val = e.target.value.toLowerCase();
        const filtered = getListFn().filter(c => c.toLowerCase().includes(val));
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

async function saveExpenseRecord({ id = "", amount, date, rawCategory }) {
    if (!currentUser) {
        alert("Devi effettuare l'accesso per salvare una spesa.");
        return;
    }

    const parsedAmount = parseFloat((amount || 0).toString().replace(',', '.')) || 0;
    const cleanDate = normalizeDateString(date) || todayStr;
    const formattedCategory = formatCategoryName(rawCategory);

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
    const ownerName = isElena ? "elena" : "paolo";
    const data = { 
        importo: parsedAmount, 
        data: cleanDate, 
        categoria: formattedCategory, 
        userId: currentUser.uid, 
        owner: ownerName,
        utente: isElena ? "Elena" : "Paolo",
        timestamp: new Date() 
    };

    if (id) {
        await updateDoc(doc(db, "spese", id), data);
    } else {
        await addDoc(collection(db, "spese"), data);
    }

    resetForm();
    await loadExpensesAndIncomes();
    refreshStoricoFrame();
}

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
        voiceBtn.innerText = "⏹️ Ascolto...";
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

        document.getElementById('expense-amount').value = parsed.amount.toFixed(2);
        document.getElementById('expense-date').value = todayStr;
        document.getElementById('expense-category').value = parsed.category;

        try {
            await saveExpenseRecord({
                id: "",
                amount: parsed.amount,
                date: todayStr,
                rawCategory: parsed.category
            });
            const ownerLabel = isUserElena(currentUser) ? "Elena" : "Paolo";
            statusEl.style.color = '#28a745';
            statusEl.innerText = `Salvata spesa di € ${parsed.amount.toFixed(2)} (${parsed.category}) per ${ownerLabel}!`;
        } catch (err) {
            console.error("Errore salvataggio spesa vocale:", err);
            statusEl.style.color = '#dc3545';
            statusEl.innerText = "Errore durante il salvataggio della spesa vocale.";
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
        voiceBtn.innerText = "🎤 Voce";
    };
}

setupVoiceExpenseRecognition();

async function loadExpensesAndIncomes() {
    try {
        const elenaLogged = isUserElena(currentUser);
        const expectedOwner = elenaLogged ? "elena" : "paolo";

        const expSnapshot = await getDocs(collection(db, "spese"));
        expenses = [];
        expSnapshot.forEach((docSnap) => {
            const data = docSnap.data();
            const recUserId = data.userId || "";
            const recOwner = resolveRecordOwner(data, currentUser);
            const belongsToUser = (recOwner === expectedOwner) || (recUserId === currentUser.uid);

            if (belongsToUser) {
                expenses.push({
                    id: docSnap.id,
                    amount: parseFloat((data.importo || data.amount || 0).toString().replace(',', '.')) || 0,
                    date: normalizeDateString(data.data || data.date || ""),
                    category: data.categoria || data.category,
                    owner: recOwner
                });
            }
        });

        const incSnapshot = await getDocs(collection(db, "entrate"));
        incomes = [];
        incSnapshot.forEach((docSnap) => {
            const data = docSnap.data();
            const recUserId = data.userId || "";
            const recOwner = resolveRecordOwner(data, currentUser);
            const belongsToUser = (recOwner === expectedOwner) || (recUserId === currentUser.uid);

            if (belongsToUser) {
                incomes.push({
                    id: docSnap.id,
                    amount: parseFloat((data.importo || data.amount || 0).toString().replace(',', '.')) || 0,
                    date: normalizeDateString(data.data || data.date || ""),
                    category: data.categoria || data.category || "Entrata",
                    owner: recOwner
                });
            }
        });

        renderExpenses();
        calculateDashboard();
    } catch (e) {
        console.error("Errore caricamento spese ed entrate:", e);
    }
}

function renderExpenses() {
    const list = document.getElementById('recent-expenses-list');
    if (!list) return;
    list.innerHTML = '';

    const todayExpenses = expenses.filter(exp => exp.date === todayStr);

    if (todayExpenses.length === 0) {
        list.innerHTML = '<div style="font-size: 12px; color: #888; text-align: center; padding: 10px;">Nessuna spesa registrata oggi.</div>';
        return;
    }

    todayExpenses.forEach(exp => {
        const dateEu = formatDateToEu(exp.date);
        list.innerHTML += `
            <div class="expense-item">
                <div class="item-info">
                    <span class="item-title">${exp.category}</span>
                    <span class="item-sub">${dateEu}</span>
                </div>
                <div class="item-actions">
                    <strong style="margin-right:8px;">€ ${exp.amount.toFixed(2)}</strong>
                    <button class="btn-edit" onclick="editExpense('${exp.id}')">✏️</button>
                    <button class="btn-danger" onclick="deleteExpense('${exp.id}')">🗑️</button>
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
        const amountInput = document.getElementById('expense-amount').value;
        const date = document.getElementById('expense-date').value;
        const rawCategory = document.getElementById('expense-category').value.trim();

        await saveExpenseRecord({
            id,
            amount: amountInput,
            date,
            rawCategory
        });
    });
}

window.editExpense = (id) => {
    const exp = expenses.find(e => e.id === id);
    if (!exp) return;

    document.getElementById('edit-expense-id').value = exp.id;
    document.getElementById('expense-amount').value = exp.amount;
    document.getElementById('expense-date').value = exp.date;
    document.getElementById('expense-category').value = exp.category;

    document.getElementById('form-expense-title').innerText = "Modifica Spesa";
    document.getElementById('cancel-edit-btn').classList.remove('hidden');
};

const cancelEditBtn = document.getElementById('cancel-edit-btn');
if (cancelEditBtn) {
    cancelEditBtn.addEventListener('click', resetForm);
}

function resetForm() {
    document.getElementById('edit-expense-id').value = '';
    document.getElementById('expense-form').reset();
    document.getElementById('expense-date').value = todayStr;

    document.getElementById('form-expense-title').innerText = "Aggiungi Nuova Spesa";
    document.getElementById('cancel-edit-btn').classList.add('hidden');
}

window.deleteExpense = async (id) => {
    if (confirm("Vuoi cancellare questa spesa?")) {
        await deleteDoc(doc(db, "spese", id));
        await loadExpensesAndIncomes();
        refreshStoricoFrame();
    }
};

function isDateInYearToDate(dateStr) {
    if (!dateStr) return false;
    return dateStr >= yearStartStr && dateStr <= todayStr;
}

function calculateDashboard() {
    const spentToday = expenses
        .filter(e => e.date === todayStr)
        .reduce((sum, e) => sum + e.amount, 0);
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

    // Dal 1° gennaio dell'anno in corso a oggi: entrate YTD meno spese YTD
    const totalIncomeYtd = incomes
        .filter(inc => isDateInYearToDate(inc.date))
        .reduce((sum, inc) => sum + inc.amount, 0);

    const totalExpensesYtd = expenses
        .filter(exp => isDateInYearToDate(exp.date))
        .reduce((sum, exp) => sum + exp.amount, 0);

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
