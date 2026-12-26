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

const radioUscita = document.getElementById('type-uscita');
const radioEntrata = document.getElementById('type-entrata');
if (radioUscita) radioUscita.addEventListener('change', updateMovementTypeColors);
if (radioEntrata) radioEntrata.addEventListener('change', updateMovementTypeColors);
updateMovementTypeColors();
