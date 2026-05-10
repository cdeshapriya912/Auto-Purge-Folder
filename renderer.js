const folderPathInput = document.getElementById('folder-path');
const selectFolderBtn = document.getElementById('select-folder-btn');
const dayCheckboxes = document.querySelectorAll('.day-check input');
const triggerTimeInput = document.getElementById('trigger-time');
const addJobBtn = document.getElementById('add-job-btn');
const jobsListEl = document.getElementById('jobs-list');
const notification = document.getElementById('notification');
const minimizeBtn = document.getElementById('minimize-btn');
const closeBtn = document.getElementById('close-btn');
const startupChk = document.getElementById('startup-chk');
const aboutBtn = document.getElementById('about-btn');
const aboutModal = document.getElementById('about-modal');
const closeModalBtn = document.getElementById('close-modal-btn');

let currentSettings = { jobs: [] };

async function loadSettings() {
    currentSettings = await window.electronAPI.getSettings();
    startupChk.checked = currentSettings.runAtStartup || false;
    renderJobs();
    updateStatus();
}

async function updateStatus() {
    const statuses = await window.electronAPI.getStatus();
    statuses.forEach(status => {
        const jobEl = document.querySelector(`[data-id="${status.id}"]`);
        if (jobEl) {
            jobEl.querySelector('.next-cleanup').textContent = status.nextCleanup;
            jobEl.querySelector('.last-cleanup').textContent = status.lastCleanup;
        }
    });
}

function renderJobs() {
    if (currentSettings.jobs.length === 0) {
        jobsListEl.innerHTML = '<div class="empty-state">No jobs configured yet.</div>';
        return;
    }

    jobsListEl.innerHTML = '';
    currentSettings.jobs.forEach(job => {
        const div = document.createElement('div');
        div.className = 'job-item';
        div.setAttribute('data-id', job.id);
        
        const daysMap = { '1': 'M', '2': 'T', '3': 'W', '4': 'T', '5': 'F', '6': 'S', '0': 'S' };
        const daysStr = job.days.map(d => daysMap[d]).join(', ');

        div.innerHTML = `
            <div class="job-info">
                <div class="job-path" title="${job.folderPath}">${job.folderPath}</div>
                <div class="job-meta">
                    <span>${daysStr} @ ${job.time}</span> | 
                    <span>Next: <span class="next-cleanup">Calculating...</span></span>
                </div>
                <div class="job-meta">
                    <span>Last Purge: <span class="last-cleanup">${job.lastCleanup || 'Never'}</span></span>
                </div>
            </div>
            <button class="remove-btn" onclick="removeJob('${job.id}')">Remove</button>
        `;
        jobsListEl.appendChild(div);
    });
}

selectFolderBtn.addEventListener('click', async () => {
    const path = await window.electronAPI.selectFolder();
    if (path) {
        folderPathInput.value = path;
    }
});

addJobBtn.addEventListener('click', async () => {
    const folderPath = folderPathInput.value;
    const days = Array.from(dayCheckboxes)
        .filter(i => i.checked)
        .map(i => i.value);
    const time = triggerTimeInput.value;

    if (!folderPath) {
        showNotification('Please select a folder path', true);
        return;
    }

    if (days.length === 0) {
        showNotification('Please select at least one day', true);
        return;
    }

    const newJob = {
        id: Date.now().toString(),
        folderPath,
        days,
        time,
        lastCleanup: 'Never'
    };

    currentSettings.jobs.push(newJob);
    const result = await window.electronAPI.saveSettings(currentSettings);
    
    if (result.success) {
        showNotification('Job added successfully!');
        folderPathInput.value = '';
        dayCheckboxes.forEach(c => c.checked = false);
        renderJobs();
        updateStatus();
    }
});

window.removeJob = async (id) => {
    currentSettings.jobs = currentSettings.jobs.filter(j => j.id !== id);
    const result = await window.electronAPI.saveSettings(currentSettings);
    if (result.success) {
        showNotification('Job removed');
        renderJobs();
        updateStatus();
    }
};

startupChk.addEventListener('change', async () => {
    currentSettings.runAtStartup = startupChk.checked;
    const result = await window.electronAPI.saveSettings(currentSettings);
    if (result.success) {
        showNotification(startupChk.checked ? 'Startup enabled' : 'Startup disabled');
    }
});

function showNotification(message, isError = false) {
    notification.textContent = message;
    notification.style.background = isError ? 'var(--danger)' : 'var(--success)';
    notification.classList.add('show');
    setTimeout(() => {
        notification.classList.remove('show');
    }, 3000);
}

// Window Controls
minimizeBtn.addEventListener('click', () => {
    window.electronAPI.minimize();
});

closeBtn.addEventListener('click', () => {
    window.electronAPI.close();
});

// About Modal
aboutBtn.addEventListener('click', () => {
    aboutModal.classList.add('active');
});

closeModalBtn.addEventListener('click', () => {
    aboutModal.classList.remove('active');
});

aboutModal.addEventListener('click', (e) => {
    if (e.target === aboutModal) {
        aboutModal.classList.remove('active');
    }
});

// Cleanup Progress Status
window.electronAPI.onCleanupStatus((data) => {
    if (data.success) {
        showNotification('Purge completed for: ' + data.jobId);
        updateStatus();
    } else {
        showNotification('Cleanup failed: ' + data.error, true);
    }
});

// Initial Load
loadSettings();

// Update status every minute
setInterval(updateStatus, 60000);
