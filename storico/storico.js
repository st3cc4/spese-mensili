import { 
    auth, db, onAuthStateChanged, signOut, 
    collection, getDocs, doc, deleteDoc 
} from "../firebase-config.js";

let allMovements = [];
let currentUser = null;
let currentUserEmail = "";
let lastAppliedUserKey = null;

function getIsoWeekString(dateObj) {
    const d = new Date(Date.UTC(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate()));
    const dayNum = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
    return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function getIsoWeekYearRange(weekStr) {
    const match = /^(\d{4})-W(\d{2})$/.exec(weekStr || "");
    if (!match) return null;
    const isoYear = parseInt(match[1], 10);
    const week = parseInt(match[2], 10);

    const jan4 = new Date(Date.UTC(isoYear, 0, 4));
    const jan4Day = jan4.getUTCDay() || 7;
    const monday = new Date(jan4);
    monday.setUTCDate(jan4.getUTCDate() - (jan4Day - 1) + (week - 1) * 7);

    const sunday = new Date(monday);
    sunday.setUTCDate(monday.getUTCDate() + 6);

    return {
        startYear: monday.getUTCFullYear(),
        endYear: sunday.getUTCFullYear()
    };
}

function getActiveYearRange() {
    const nowYear = new Date().getFullYear();
    const filterType = document.getElementById('filter-type')?.value || 'day';

    if (filterType === 'day') {
        const dayVal = document.getElementById('select-day')?.value || '';
        const y = parseInt(dayVal.slice(0, 4), 10);
        if (!Number.isNaN(y)) return { startYear: y, endYear: y };
    } else if (filterType === 'month') {
        const monthVal = document.getElementById('select-month')?.value || '';
        const y = parseInt(monthVal.slice(0, 4), 10);
        if (!Number.isNaN(y)) return { startYear: y, endYear: y };
    } else if (filterType === 'year') {
        const y = parseInt(document.getElementById('select-year')?.value || '', 10);
        if (!Number.isNaN(y)) return { startYear: y, endYear: y };
    } else if (filterType === 'week') {
        const weekVal = document.getElementById('select-week')?.value || '';
        const range = getIsoWeekYearRange(weekVal);
        if (range) return range;
    } else if (filterType === 'custom') {
        const rangePicker = document.getElementById('date-range-picker');
        const dates = rangePicker?._flatpickr?.selectedDates;
        if (dates && dates.length === 2) {
            const y1 = dates[0].getFullYear();
            const y2 = dates[1].getFullYear();
            return { startYear: Math.min(y1, y2), endYear: Math.max(y1, y2) };
        }
    }

    return { startYear: 2024, endYear: nowYear + 1 };
}

function applyAccountCheckboxForUser(email, uid, force = false) {
    const chk1 = document.getElementById('chk-user1'); // Paolo
    const chk2 = document.getElementById('chk-user2'); // Elena
    if (!chk1 || !chk2) return;

    const cleanEmail = (email || "").toLowerCase().trim();
    const key = `${uid || ""}|${cleanEmail}`;
    if (!force && lastAppliedUserKey === key) return;

    const isElena = cleanEmail.includes("ele");
    chk1.checked = !isElena;
    chk2.checked = isElena;
    lastAppliedUserKey = key;
}

window.addEventListener('message', (event) => {
    if (!event.data) return;

    if (event.data.type === 'SET_ACTIVE_USER') {
        currentUserEmail = event.data.email || currentUserEmail;
        applyAccountCheckboxForUser(currentUserEmail, event.data.uid || currentUser?.uid || "", false);
        loadStoricoData();
    } else if (event.data.type === 'REFRESH_STORICO') {
        const emailToCheck = event.data.email || currentUser?.email || currentUserEmail;
        if (emailToCheck && !lastAppliedUserKey) {
            applyAccountCheckboxForUser(emailToCheck, currentUser?.uid || "", false);
        }
        loadStoricoData();
    }
});

window.refreshStoricoData = function() {
    const emailToCheck = currentUser?.email || currentUserEmail;
    if (emailToCheck && !lastAppliedUserKey) {
        applyAccountCheckboxForUser(emailToCheck, currentUser?.uid || "", false);
    }
    loadStoricoData();
};

document.addEventListener('DOMContentLoaded', () => {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');

    const filterType = document.getElementById('filter-type');
    if (filterType) filterType.value = 'day';

    const dayInput = document.getElementById('select-day');
    if (dayInput) dayInput.value = `${year}-${month}-${day}`;

    const monthInput = document.getElementById('select-month');
    if (monthInput) monthInput.value = `${year}-${month}`;

    const weekInput = document.getElementById('select-week');
    if (weekInput) weekInput.value = getIsoWeekString(now);

    const yearSelect = document.getElementById('select-year');
    if (yearSelect) {
        yearSelect.innerHTML = '';
        for (let y = year + 1; y >= 2024; y--) {
            const opt = document.createElement('option');
            opt.value = y;
            opt.textContent = y;
            if (y === year) opt.selected = true;
            yearSelect.appendChild(opt);
        }
    }

    if (typeof flatpickr !== 'undefined') {
        flatpickr("#date-range-picker", {
            mode: "range",
            dateFormat: "Y-m-d",
            locale: "it",
            onChange: function(selectedDates) {
                if (selectedDates.length === 2) {
                    loadStoricoData();
                }
            }
        });
    }

    updateFilterVisibility();

    if (filterType) {
        filterType.addEventListener('change', () => {
            updateFilterVisibility();
            loadStoricoData();
        });
    }

    const dateInputsToReload = ['select-day', 'select-month', 'select-week', 'select-year'];
    dateInputsToReload.forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.addEventListener('change', loadStoricoData);
        }
    });

    const inputsToWatch = [
        'search-input', 'chk-user1', 'chk-user2'
    ];
    
    inputsToWatch.forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.addEventListener('input', applyFilters);
            el.addEventListener('change', applyFilters);
        }
    });

    const logoutBtnStorico = document.getElementById('logout-btn-storico');
    if (logoutBtnStorico) {
        logoutBtnStorico.addEventListener('click', async () => {
            try {
                window.parent.postMessage({ type: 'LOGOUT_FROM_HISTORY' }, '*');
                await signOut(auth);
            } catch (e) {
                console.error("Errore durante il logout:", e);
            }
        });
    }
});

function updateFilterVisibility() {
    const type = document.getElementById('filter-type').value;
    
    document.getElementById('selector-day-container').classList.add('hidden');
    document.getElementById('selector-week-container').classList.add('hidden');
    document.getElementById('selector-month-container').classList.add('hidden');
    document.getElementById('selector-year-container').classList.add('hidden');
    document.getElementById('custom-date-container').classList.add('hidden');

    if (type === 'day') {
        document.getElementById('selector-day-container').classList.remove('hidden');
    } else if (type === 'week') {
        document.getElementById('selector-week-container').classList.remove('hidden');
    } else if (type === 'month') {
        document.getElementById('selector-month-container').classList.remove('hidden');
    } else if (type === 'year') {
        document.getElementById('selector-year-container').classList.remove('hidden');
    } else if (type === 'custom') {
        document.getElementById('custom-date-container').classList.remove('hidden');
    }
}

function isUserElenaByEmail(email) {
    if (!email) return false;
    return email.toLowerCase().includes("ele");
}

onAuthStateChanged(auth, async (user) => {
    if (user) {
        currentUser = user;
        currentUserEmail = user.email || currentUserEmail;
        applyAccountCheckboxForUser(currentUserEmail, user.uid, false);
        await loadStoricoData();
    } else {
        currentUser = null;
        currentUserEmail = "";
        lastAppliedUserKey = null;
        allMovements = [];
        applyFilters();
    }
});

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
    const emailToCheck = user?.email || currentUserEmail;
    if (user && recUserId && recUserId === user.uid) {
        return isUserElenaByEmail(emailToCheck) ? "elena" : "paolo";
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

async function fetchCollection(collectionName, defaultType, ownerFallback) {
    const list = [];
    try {
        const snap = await getDocs(collection(db, collectionName));
        snap.forEach((docSnap) => {
            const data = docSnap.data();
            const rawTipo = (data.tipo || data.type || defaultType || "uscita").toString().toLowerCase();
            const tipo = rawTipo.includes("entr") ? "entrata" : "uscita";
            list.push({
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
        // Ignora collezioni annuali non ancora presenti
    }
    return list;
}

async function loadStoricoData() {
    try {
        const { startYear, endYear } = getActiveYearRange();
        const owners = ["paolo", "elena"];
        const names = [];

        owners.forEach(owner => {
            for (let y = endYear; y >= startYear; y--) {
                names.push({ name: `movimenti_${y}_${owner}`, type: "uscita", owner });
            }
        });
        names.push({ name: "spese", type: "uscita", owner: "paolo" });
        names.push({ name: "entrate", type: "entrata", owner: "paolo" });

        const batches = await Promise.all(
            names.map(item => fetchCollection(item.name, item.type, item.owner))
        );

        const seen = new Set();
        const merged = [];
        batches.flat().forEach(item => {
            const key = `${item.collectionName}:${item.id}`;
            if (seen.has(key)) return;
            seen.add(key);
            merged.push(item);
        });

        allMovements = merged;
        applyFilters();
    } catch (e) {
        console.error("Errore caricamento dati storico:", e);
    }
}

function applyFilters() {
    const chk1 = document.getElementById('chk-user1');
    const chk2 = document.getElementById('chk-user2');
    const showPaolo = chk1 ? chk1.checked : false;
    const showElena = chk2 ? chk2.checked : false;
    const filterType = document.getElementById('filter-type').value;
    const searchText = (document.getElementById('search-input').value || "").toLowerCase().trim();

    let filtered = allMovements.filter(item => {
        const matchesAccount = (item.owner === 'elena' && showElena) || (item.owner !== 'elena' && showPaolo);
        if (!matchesAccount) return false;

        if (searchText) {
            const matchCat = item.category.toLowerCase().includes(searchText);
            const matchAmount = item.amount.toString().includes(searchText);
            const matchDate = item.date.includes(searchText);
            const matchType = item.type.toLowerCase().includes(searchText);
            if (!matchCat && !matchAmount && !matchDate && !matchType) return false;
        }
        return true;
    });

    filtered = filtered.filter(item => {
        if (!item.date) return false;
        const parts = item.date.split('-');
        if (parts.length !== 3) return false;
        const itemDate = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]));

        if (filterType === 'day') {
            const dayVal = document.getElementById('select-day').value;
            return item.date === dayVal;
        } else if (filterType === 'week') {
            const weekVal = document.getElementById('select-week').value;
            if (!weekVal) return true;
            return getIsoWeekString(itemDate) === weekVal;
        } else if (filterType === 'month') {
            const monthVal = document.getElementById('select-month').value;
            if (!monthVal) return true;
            const [selYear, selMonth] = monthVal.split('-');
            return parts[0] === selYear && parts[1] === selMonth;
        } else if (filterType === 'year') {
            const yearVal = document.getElementById('select-year').value;
            return parts[0] === yearVal;
        } else if (filterType === 'custom') {
            const rangePicker = document.getElementById('date-range-picker');
            if (rangePicker && rangePicker._flatpickr) {
                const dates = rangePicker._flatpickr.selectedDates;
                if (dates.length === 2) {
                    const start = new Date(dates[0]);
                    start.setHours(0,0,0,0);
                    const end = new Date(dates[1]);
                    end.setHours(23,59,59,999);
                    return itemDate >= start && itemDate <= end;
                }
            }
        }
        return true;
    });

    const totalIncome = filtered
        .filter(item => item.type === 'entrata')
        .reduce((sum, e) => sum + e.amount, 0);
    const totalExpenses = filtered
        .filter(item => item.type !== 'entrata')
        .reduce((sum, e) => sum + e.amount, 0);
    const balance = totalIncome - totalExpenses;

    document.getElementById('filter-total-val').innerText = `€ ${totalExpenses.toFixed(2)}`;
    document.getElementById('filter-income-val').innerText = `€ ${totalIncome.toFixed(2)}`;
    
    const balanceEl = document.getElementById('filter-balance');
    balanceEl.innerText = `€ ${balance.toFixed(2)}`;
    balanceEl.style.color = balance >= 0 ? '#28a745' : '#dc3545';

    const categoryMap = {};
    filtered.forEach(item => {
        categoryMap[item.category] = (categoryMap[item.category] || 0) + item.amount;
    });

    const categoryListEl = document.getElementById('category-totals-list');
    categoryListEl.innerHTML = '';
    
    const sortedCategories = Object.entries(categoryMap).sort((a, b) => b[1] - a[1]);
    if (sortedCategories.length === 0) {
        categoryListEl.innerHTML = '<div style="font-size: 13px; color: #888; padding: 5px;">Nessun movimento trovato per i filtri selezionati.</div>';
    } else {
        sortedCategories.forEach(([cat, amount]) => {
            categoryListEl.innerHTML += `
                <div class="metric-box-row" style="padding: 6px 10px; margin-bottom: 4px; background: #fff; border: 1px solid #ddd; border-radius: 4px;">
                    <span style="font-size: 13px; font-weight: 500;">${cat}</span>
                    <strong style="font-size: 13px;">€ ${amount.toFixed(2)}</strong>
                </div>
            `;
        });
    }

    const expensesListEl = document.getElementById('filtered-expenses-list');
    expensesListEl.innerHTML = '';

    if (filtered.length === 0) {
        expensesListEl.innerHTML = '<div style="font-size: 13px; color: #888; text-align: center; padding: 10px;">Nessun movimento trovato.</div>';
        return;
    }

    filtered.sort((a, b) => new Date(b.date) - new Date(a.date));

    filtered.forEach(item => {
        const parts = item.date.split('-');
        const dateEu = parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : item.date;
        const isEntrata = item.type === 'entrata';
        const color = isEntrata ? '#28a745' : '#dc3545';
        const sign = isEntrata ? '+' : '-';
        
        expensesListEl.innerHTML += `
            <div class="expense-item" style="display: flex; justify-content: space-between; align-items: center; padding: 8px 10px; border-bottom: 1px solid #eee;">
                <div class="item-info">
                    <span class="item-title" style="font-weight: bold; font-size: 14px; display: block;">${item.category}</span>
                    <span class="item-sub" style="font-size: 12px; color: #666;">${dateEu} (${item.owner.toUpperCase()})</span>
                </div>
                <div class="item-actions" style="display: flex; align-items: center; gap: 6px;">
                    <strong style="margin-right:6px; font-size: 14px; color: ${color};">${sign} € ${item.amount.toFixed(2)}</strong>
                    <button class="btn-edit" onclick="window.editExpenseFromHistory('${item.id}', '${item.collectionName}', ${item.amount}, '${item.date}', '${item.category}', '${item.type}')" style="background: #ffc107; border: none; padding: 4px 8px; border-radius: 3px; cursor: pointer;">✏️</button>
                    <button class="btn-danger" onclick="window.deleteExpenseFromHistory('${item.id}', '${item.collectionName}')" style="background: #dc3545; color: white; border: none; padding: 4px 8px; border-radius: 3px; cursor: pointer;">🗑️</button>
                </div>
            </div>
        `;
    });
}

window.editExpenseFromHistory = function(id, collectionName, amount, date, category, type) {
    localStorage.setItem('edit_id', id);
    localStorage.setItem('edit_collection', collectionName);
    localStorage.setItem('edit_amount', amount);
    localStorage.setItem('edit_date', date);
    localStorage.setItem('edit_category', category);
    localStorage.setItem('edit_type', type || 'uscita');

    window.parent.postMessage({ type: 'EDIT_EXPENSE_FROM_HISTORY', id }, '*');
};

window.deleteExpenseFromHistory = async function(id, collectionName) {
    if (confirm("Vuoi cancellare questo movimento?")) {
        try {
            await deleteDoc(doc(db, collectionName, id));
            await loadStoricoData();
        } catch (e) {
            console.error("Errore durante la cancellazione:", e);
            alert("Errore durante la cancellazione del movimento.");
        }
    }
};
