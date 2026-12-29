const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

class Element {
    constructor() {
        this.children = [];
        this.attributes = {};
        this.value = '';
        this.defaultValue = '';
        this.textContent = '';
    }
    set innerHTML(value) {
        this.html = value;
        this.rows = new Element();
        this.status = new Element();
    }
    querySelector(selector) {
        return selector === '#designerManagementRows' ? this.rows : this.status;
    }
    setAttribute(name, value) { this.attributes[name] = value; }
    addEventListener(name, callback) { this[name] = callback; }
    appendChild(child) { this.children.push(child); }
    append(...children) { this.children.push(...children); }
}

(async () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'public', 'app2.js'), 'utf8');
    const start = source.indexOf('async function showDesignerWeeklyAnalytics()');
    const end = source.indexOf('// SECTION 2: DESIGNER SELF-VIEW', start);
    assert.ok(start >= 0 && end > start);
    const main = new Element();
    let request;
    let failSave = false;
    const sheets = [];
    const context = {
        window: {},
        console,
        AbortController,
        setTimeout,
        clearTimeout,
        Date: class extends Date {
            constructor(...args) { super(...(args.length ? args : ['2026-03-01T12:00:00Z'])); }
        },
        currentUserRole: 'hr',
        document: { getElementById: () => main, createElement: () => new Element() },
        db: { collection: () => ({ where: () => ({ get: async () => ({ docs: [
            { id: 'without-hours', data: () => ({ name: 'Amy', email: 'amy@example.test' }) },
            { id: 'left', data: () => ({ name: 'Bea', leavingDate: '2025-01-01' }) }
        ] }) }) }) },
        apiCall: async (endpoint, options) => {
            request = { endpoint, options };
            if (failSave) throw new Error('Rejected');
            return { success: true };
        },
        XLSX: { utils: {
            book_new: () => ({}),
            aoa_to_sheet: data => ({ data }),
            book_append_sheet: (book, sheet, name) => sheets.push({ sheet, name })
        }, writeFile: () => {} },
        alert: message => { throw new Error(message); },
        setActiveNav: () => {},
        showLoading: () => {},
        hideLoading: () => {}
    };
    vm.createContext(context);
    vm.runInContext(source.slice(start, end), context);
    await context.showDesignerManagement();
    assert.match(main.html, /Designer Leaving Dates/);
    assert.equal(main.rows.children.length, 2, 'Includes designers without timesheets');
    const input = main.rows.children[0].children[2].children[0];
    const status = main.rows.children[0].children[2].children[1];
    const badge = main.rows.children[0].children[3].children[0];
    const leftBadge = main.rows.children[1].children[3].children[0];
    assert.equal(badge.textContent, 'Active');
    assert.equal(leftBadge.textContent, 'Left');
    input.value = '2026-03-01';
    await context.saveDesignerLeavingDate('without-hours', input, status, badge);
    assert.equal(request.endpoint, 'users?uid=without-hours');
    assert.deepEqual(JSON.parse(request.options.body), { leavingDate: '2026-03-01' });
    assert.equal(input.defaultValue, '2026-03-01');
    assert.equal(status.textContent, 'Saved');
    assert.equal(badge.textContent, 'Active', 'Leaving date is inclusive');
    input.value = '2026-02-28';
    await context.saveDesignerLeavingDate('without-hours', input, status, badge);
    assert.equal(badge.textContent, 'Left');
    input.value = '2026-03-02';
    await context.saveDesignerLeavingDate('without-hours', input, status, badge);
    assert.equal(badge.textContent, 'Active');
    input.value = '';
    await context.saveDesignerLeavingDate('without-hours', input, status, badge);
    assert.deepEqual(JSON.parse(request.options.body), { leavingDate: null });
    assert.equal(badge.textContent, 'Active');
    failSave = true;
    input.value = '2026-02-01';
    await context.saveDesignerLeavingDate('without-hours', input, status, badge);
    assert.equal(input.value, '');
    assert.equal(badge.textContent, 'Active', 'Failed saves do not change status');
    assert.match(status.textContent, /Failed to save/);
    assert.equal(input.disabled, false);

    for (const role of ['director', 'coo', 'hr']) {
        context.currentUserRole = role;
        const dashboard = context.renderDesignerAnalyticsDashboard(
            [], [], [], { totalHoursAllTime: 0, totalDesigners: 0, avgHoursPerDesigner: 0 }, [], []
        );
        assert.doesNotMatch(dashboard, /showDesignerManagement\(\)/);
        assert.equal(dashboard.includes('showEmployeeHourlyRates()'), role !== 'hr');
    }

    const designers = [
        { name: 'Left', leavingDate: '2025-01-01', totalHours: 1, weeksActive: 1, avgWeeklyHours: 1, avgDailyHours: 1, projectsWorked: 1, uniqueWorkingDays: 1 },
        { name: 'Active', leavingDate: null, totalHours: 2, weeksActive: 1, avgWeeklyHours: 2, avgDailyHours: 2, projectsWorked: 1, uniqueWorkingDays: 1, weeklyHours: { '2026-01-05': 2 } }
    ];
    const weeklyTotals = [{ week: '2026-01-05', weekLabel: 'Jan 5', total: 2 }];
    const monthlyTotals = [{ month: '2026-01-01', monthLabel: 'January', total: 2 }];
    assert.doesNotMatch(context.renderAllDesignersTable(designers), /Leaving Date|2025-01-01/);
    const weekly = context.renderWeeklyMatrix(designers, weeklyTotals);
    assert.doesNotMatch(weekly, /Left|2025-01-01/);
    assert.match(weekly, /Active/);
    assert.doesNotMatch(context.renderMonthlyMatrix(designers, monthlyTotals), /Left|2025-01-01/);

    context.apiCall = async () => ({ success: true, data: { designers, weeklyTotals, monthlyTotals } });
    await context.downloadDesignerWeeklyExcel();
    await context.downloadDesignerMonthlyExcel();
    assert.equal(sheets.length, 3);
    for (const { sheet } of sheets) {
        assert.doesNotMatch(JSON.stringify(sheet.data), /Leaving Date|2025-01-01/);
    }
    assert.doesNotMatch(JSON.stringify(sheets[1].sheet.data), /Left/);
    assert.doesNotMatch(JSON.stringify(sheets[2].sheet.data), /Left/);

    context.window.addEventListener = () => {};
    context.document.readyState = 'complete';
    context.window._monthlyReportData = { designers, monthlyTotals, projectReport: [], projectNumberById: {} };
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'timesheet-monthly-report-patch.js'), 'utf8'), context);
    context.window.generateDesignerMonthlyExcel('2026-01-01');
    assert.doesNotMatch(JSON.stringify(sheets[3].sheet.data), /Leaving Date|2025-01-01|Left/);
    assert.match(JSON.stringify(sheets[3].sheet.data), /Active/);

    const projectRows = [
        { projectNumber: 'N1', projectCode: 'P1', projectName: 'Under', maxAllocatedHours: 100, totalHours: 70, designers: [{ name: 'One', totalHours: 42 }, { name: 'Two', totalHours: 28 }] },
        { projectNumber: 'N2', projectCode: 'P2', projectName: 'Over', maxAllocatedHours: 80, totalHours: 100, designers: [{ name: 'One', totalHours: 100 }] },
        { projectCode: 'P3', projectName: 'Even', maxAllocatedHours: 20, totalHours: 20, designers: [{ name: 'One', totalHours: 20 }] },
        { projectCode: 'P4', projectName: 'Unallocated', maxAllocatedHours: 0, totalHours: 20, designers: [{ name: 'Two', totalHours: 20 }] }
    ];
    context.window._analyticsData = { projectReport: projectRows };
    assert.match(context.renderProjectReport(projectRows), /Download Project Hours P\/L/);
    let fxCalls = 0;
    context.fetch = async url => {
        assert.equal(url, 'https://api.frankfurter.dev/v2/rates?base=INR');
        fxCalls++;
        return { ok: true, json: async () => [
            { base: 'INR', quote: 'CAD', rate: 0.02, date: '2026-02-27' },
            { base: 'INR', quote: 'USD', rate: 0.01, date: '2026-02-27' }
        ] };
    };
    async function runProjectReport() {
        const apiCall = context.apiCall;
        context.apiCall = async (endpoint, options) => {
            if (endpoint.startsWith('timesheets?action=designer_weekly_report&reportFrom=')) {
                return { success: true, data: { reportRange: { from: '2026-03-01', to: '2026-03-31' }, projectReport: context.window._analyticsData.projectReport.map(project => ({
                    ...project,
                    selectedRangeHours: Object.hasOwn(project, 'selectedRangeHours') ? project.selectedRangeHours : project.totalHours,
                    designers: project.designers.map(designer => Object.hasOwn(project, 'selectedRangeHours') ? designer : ({
                        ...designer,
                        selectedRangeHours: Object.hasOwn(designer, 'selectedRangeHours') ? designer.selectedRangeHours : designer.totalHours
                    }))
                })) } };
            }
            return apiCall(endpoint, options);
        };
        try {
            return await context.downloadProjectHoursVarianceReport('2026-03-01', '2026-03-31');
        } finally {
            context.apiCall = apiCall;
        }
    }
    const projectSheetIndex = sheets.length;
    await runProjectReport();
    assert.equal(fxCalls, 0, 'HR does not load exchange rates');
    assert.equal(sheets[projectSheetIndex].name, 'Project Summary');
    assert.equal(sheets[projectSheetIndex + 1].name, 'Designer Details');
    const projectSummary = sheets[projectSheetIndex].sheet.data;
    const projectDetails = sheets[projectSheetIndex + 1].sheet.data;
    assert.equal(projectSummary[4][0], 'Project Number');
    assert.equal(projectSummary[5][0], 'N1');
    assert.equal(projectSummary[7][0], '', 'Project code is not substituted for a missing number');
    assert.equal(projectDetails[4][0], 'N1');
    assert.equal(projectSummary[4].length, 9, 'HR receives hours only');
    assert.deepEqual(Array.from(projectSummary[4].slice(5)), ['Allocated Hours (Lifetime)', 'Spent Hours (Lifetime)', 'Spent Hours (Period)', 'Designers (Period)']);
    assert.deepEqual(Array.from(projectSummary[5].slice(5)), [100, 70, 70, 2]);
    assert.deepEqual(Array.from(projectSummary[6].slice(5)), [80, 100, 100, 1]);
    assert.deepEqual(Array.from(projectSummary[7].slice(5)), [20, 20, 20, 1]);
    assert.deepEqual(Array.from(projectSummary[8].slice(5)), ['', 20, 20, 1]);
    assert.deepEqual(Array.from(projectDetails[4].slice(2)), ['One', '', 42, 60]);
    assert.deepEqual(Array.from(projectDetails[5].slice(2)), ['Two', '', 28, 40]);

    context.currentUserRole = 'director';
    const employees = Array.from({ length: 10 }, (_, i) => ({
        uid: 'user' + i, email: `user${i}@example.test`, hourlyRate: (i + 1) * 10
    }));
    context.apiCall = async endpoint => {
        assert.equal(endpoint, 'users?includeInactive=true');
        return { success: true, data: employees };
    };
    context.window._analyticsData = { projectReport: [{
        projectNumber: 'PN-10', projectCode: 'not-the-number', projectName: 'Ten designers',
        poValue: 10000, poCurrency: 'cad',
        maxAllocatedHours: 20, totalHours: 10,
        designers: employees.map(user => ({ uid: user.uid, email: user.email, name: user.uid, totalHours: 1 }))
    }] };
    const costsIndex = sheets.length;
    await runProjectReport();
    const costsSummary = sheets[costsIndex].sheet.data;
    const costsDetails = sheets[costsIndex + 1].sheet.data;
    assert.deepEqual(Array.from(costsSummary[4].slice(9)), ['P.O. Value (INR)', 'Spent Amount (Period)', 'Employee Cost (Lifetime, INR)', 'Profit/Loss (Lifetime, INR)', 'Warning']);
    assert.deepEqual(Array.from(costsSummary[5].slice(0, 1)), ['PN-10']);
    assert.deepEqual(Array.from(costsSummary[5].slice(9)), [500000, 550, 550, 499450, '']);
    assert.deepEqual(Array.from(costsDetails[3].slice(6)), ['Hourly Rate', 'Spent Amount (Period)', 'Warning']);
    assert.deepEqual(Array.from(costsDetails[4].slice(6)), [10, 10, '']);
    assert.deepEqual(Array.from(costsDetails[13].slice(6)), [100, 100, '']);
    assert.match(costsSummary[1][0], /current INR hourly rates/);

    employees[0].hourlyRate = 0;
    delete employees[1].hourlyRate;
    context.window._analyticsData.projectReport[0].designers[2].uid = 'old-uid';
    const missingIndex = sheets.length;
    await runProjectReport();
    assert.deepEqual(Array.from(sheets[missingIndex].sheet.data[5].slice(9)), [500000, '', '', '', 'Period cost: Missing rates: 1; Lifetime cost: Missing rates: 1']);
    assert.deepEqual(Array.from(sheets[missingIndex + 1].sheet.data[4].slice(6)), [0, 0, '']);
    assert.deepEqual(Array.from(sheets[missingIndex + 1].sheet.data[5].slice(6)), ['', '', 'Hourly rate unavailable']);
    assert.deepEqual(Array.from(sheets[missingIndex + 1].sheet.data[6].slice(6)), [30, 30, '']);

    employees.push({ uid: 'duplicate', email: 'user2@example.test', hourlyRate: 999 });
    const ambiguousIndex = sheets.length;
    await runProjectReport();
    assert.equal(sheets[ambiguousIndex].sheet.data[5][10], '');
    assert.match(JSON.stringify(sheets[ambiguousIndex].sheet.data), /Missing rates: 2/);
    employees.pop();

    context.window._analyticsData.projectReport[0].totalHours = 11;
    const incompleteIndex = sheets.length;
    await runProjectReport();
    assert.equal(sheets[incompleteIndex].sheet.data[5][10], '');
    assert.match(sheets[incompleteIndex].sheet.data[5][13], /Period cost: Incomplete designer hours/);
    assert.match(sheets[incompleteIndex].sheet.data[5][13], /Period cost: Missing rates: 1/);
    assert.match(sheets[incompleteIndex].sheet.data[5][13], /Lifetime cost: Incomplete designer hours/);
    assert.match(sheets[incompleteIndex].sheet.data[5][13], /Lifetime cost: Missing rates: 1/);

    context.currentUserRole = 'coo';
    context.window._analyticsData = { projectReport: [{
        projectNumber: 'PN-ROUND', projectName: 'Rounded', maxAllocatedHours: 5, totalHours: 3,
        designers: [{ uid: 'fraction1', totalHours: 1.25 }, { uid: 'fraction2', totalHours: 1.75 }]
    }] };
    employees.push({ uid: 'fraction1', hourlyRate: 67.45 }, { uid: 'fraction2', hourlyRate: 20.25 });
    const roundedIndex = sheets.length;
    await runProjectReport();
    assert.deepEqual(Array.from(sheets[roundedIndex].sheet.data[5].slice(9)), ['', 119.75, 119.75, '', 'P.O. value unavailable']);
    assert.equal(sheets[roundedIndex + 1].sheet.data[4][7], 84.31);
    assert.equal(sheets[roundedIndex + 1].sheet.data[5][7], 35.44);

    context.window._analyticsData.projectReport[0].poValue = 0;
    const noCurrencyIndex = sheets.length;
    await runProjectReport();
    assert.deepEqual([sheets[noCurrencyIndex].sheet.data[5][9], sheets[noCurrencyIndex].sheet.data[5][13]], ['', 'P.O. currency unavailable']);
    assert.deepEqual(Array.from(sheets[noCurrencyIndex].sheet.data[5].slice(12)), ['', 'P.O. currency unavailable']);
    context.window._analyticsData.projectReport[0].poValue = 'invalid';
    const invalidPoIndex = sheets.length;
    await runProjectReport();
    assert.deepEqual([sheets[invalidPoIndex].sheet.data[5][9], sheets[invalidPoIndex].sheet.data[5][13]], ['', 'Invalid P.O. value']);

    context.window._analyticsData.projectReport[0].poValue = 1200;
    context.window._analyticsData.projectReport[0].poCurrency = 'INR';
    const callsBeforeInr = fxCalls;
    const inrIndex = sheets.length;
    await runProjectReport();
    assert.equal(fxCalls, callsBeforeInr, 'INR-only reports do not request exchange rates');
    assert.deepEqual([sheets[inrIndex].sheet.data[5][9], sheets[inrIndex].sheet.data[5][13]], [1200, '']);
    context.window._analyticsData.projectReport[0].poCurrency = 'XYZ';
    const unsupportedIndex = sheets.length;
    await runProjectReport();
    assert.deepEqual([sheets[unsupportedIndex].sheet.data[5][9], sheets[unsupportedIndex].sheet.data[5][13]], ['', 'Exchange rate unavailable for XYZ']);
    assert.deepEqual(Array.from(sheets[unsupportedIndex].sheet.data[5].slice(12)), ['', 'Exchange rate unavailable for XYZ']);
    context.window._analyticsData.projectReport[0].poCurrency = 'USD';
    const savedFetch = context.fetch;
    context.fetch = async () => { throw new Error('Network unavailable'); };
    const sheetsBeforeFxFailure = sheets.length;
    await assert.rejects(runProjectReport(), /Could not load reference exchange rates.*Network unavailable/);
    assert.equal(sheets.length, sheetsBeforeFxFailure);
    context.fetch = savedFetch;

    context.window._analyticsData = { projectReport: [{
        projectNumber: 'RANGE', projectName: 'Range', maxAllocatedHours: 40, totalHours: 50, selectedRangeHours: 7,
        poValue: 2500, poCurrency: 'INR',
        designers: [
            { uid: 'fraction1', name: 'One', totalHours: 15, selectedRangeHours: 3 },
            { uid: 'fraction2', name: 'Two', totalHours: 20, selectedRangeHours: 4 },
            { uid: 'other', name: 'Outside range', totalHours: 15 }
        ]
    }] };
    employees.push({ uid: 'other', hourlyRate: 50 });
    const rangeIndex = sheets.length;
    await runProjectReport();
    assert.deepEqual(Array.from(sheets[rangeIndex].sheet.data[5].slice(5)), [40, 50, 7, 2, 2500, 283.35, 2166.75, 333.25, '']);
    assert.deepEqual(Array.from(sheets[rangeIndex + 1].sheet.data[4].slice(2, 6)), ['One', '', 3, 42.86]);
    assert.deepEqual(Array.from(sheets[rangeIndex + 1].sheet.data[5].slice(2, 6)), ['Two', '', 4, 57.14]);
    assert.equal(sheets[rangeIndex + 1].sheet.data.length, 6, 'Designers outside the range are excluded');
    assert.match(sheets[rangeIndex].sheet.data[2][0], /2026-03-01.*2026-03-31/);
    context.window._analyticsData.projectReport[0].poValue = 2000;
    const lossIndex = sheets.length;
    await runProjectReport();
    assert.deepEqual(Array.from(sheets[lossIndex].sheet.data[5].slice(12)), [-166.75, '']);
    context.window._analyticsData.projectReport[0].poValue = 2166.75;
    const evenIndex = sheets.length;
    await runProjectReport();
    assert.deepEqual(Array.from(sheets[evenIndex].sheet.data[5].slice(12)), [0, '']);
    delete employees.find(user => user.uid === 'other').hourlyRate;
    const historicalMissingIndex = sheets.length;
    await runProjectReport();
    assert.deepEqual(Array.from(sheets[historicalMissingIndex].sheet.data[5].slice(10)), [283.35, '', '', 'Lifetime cost: Missing rates: 1']);
    employees.find(user => user.uid === 'other').hourlyRate = 50;
    context.window._analyticsData.projectReport[0].totalHours = 51;
    const lifetimeIncompleteIndex = sheets.length;
    await runProjectReport();
    assert.deepEqual(Array.from(sheets[lifetimeIncompleteIndex].sheet.data[5].slice(11)), ['', '', 'Lifetime cost: Incomplete designer hours']);
    context.window._analyticsData = { projectReport: [{
        projectNumber: 'ZERO', projectName: 'No hours', maxAllocatedHours: 0, totalHours: 0, selectedRangeHours: 0,
        poValue: 500, poCurrency: 'INR',
        designers: [{ uid: 'no-rate', name: 'No rate', totalHours: 0, selectedRangeHours: 0 }]
    }] };
    const zeroIndex = sheets.length;
    await runProjectReport();
    assert.deepEqual(Array.from(sheets[zeroIndex].sheet.data[5].slice(9)), [500, 0, 0, 500, '']);
    assert.deepEqual(Array.from(sheets[zeroIndex + 1].sheet.data[4].slice(6)), ['', 0, '']);
    assert.doesNotMatch(JSON.stringify(sheets[zeroIndex].sheet.data), /Cost warnings/);
    await assert.rejects(context.downloadProjectHoursVarianceReport('2026-03-31', '2026-03-01'), /valid date range/);
    context.apiCall = async () => ({ success: true, data: { projectReport: [] } });
    await assert.rejects(context.downloadProjectHoursVarianceReport('2026-03-01', '2026-03-31'), /backend does not support/);
    context.apiCall = async () => ({ success: true, data: { reportRange: { from: '2026-03-01', to: '2026-03-31' }, projectReport: [] } });
    await assert.rejects(context.downloadProjectHoursVarianceReport('2026-03-01', '2026-03-31'), /No project hours found/);

    context.apiCall = async () => ({ success: false, error: 'Rates unavailable' });
    const beforeFailure = sheets.length;
    await assert.rejects(runProjectReport(), /Rates unavailable/);
    assert.equal(sheets.length, beforeFailure);
    context.currentUserRole = 'hr';
    context.window._analyticsData = { projectReport: [{ totalHours: null, maxAllocatedHours: 10, designers: [] }] };
    const sheetsBeforeInvalid = sheets.length;
    await assert.rejects(runProjectReport(), /Invalid hours/);
    assert.equal(sheets.length, sheetsBeforeInvalid);

    const reportElements = {
        designerReportFrom: { value: '2026-03-01' },
        designerReportTo: { value: '2026-03-10' },
        designerReportStatus: { textContent: '' },
        designerReportDownload: { disabled: false }
    };
    context.document.getElementById = id => reportElements[id];
    const users = [
        { uid: 'before', name: 'Before', leavingDate: '2026-02-28' },
        { uid: 'start', name: 'Start', leavingDate: '2026-03-01' },
        { uid: 'end', name: 'End', leavingDate: '2026-03-10' },
        { uid: 'future', name: 'Future', leavingDate: '2026-03-11', email: 'future@example.test' },
        { uid: 'later', name: 'Later', joinDate: '2026-03-11' },
        { uid: 'no-hours', name: 'No Hours' },
        { uid: 'inactive-no-date', name: 'Inactive No Date', status: 'inactive' },
        { uid: 'inactive-before', name: 'Inactive Before', status: 'inactive', leavingDate: '2026-02-28' },
        { uid: 'inactive-start', name: 'Inactive Start', status: 'inactive', leavingDate: '2026-03-01' },
        { uid: 'inactive-end', name: 'Inactive End', status: 'inactive', leavingDate: '2026-03-10' },
        { uid: 'inactive-future', name: 'Inactive Future', status: 'inactive', leavingDate: '2026-03-11' },
        { uid: 'suspended', name: 'Suspended', status: 'suspended', leavingDate: '2026-03-05' }
    ];
    const entries = [
        { designerUid: 'start', date: '2026-03-01T00:00:00.000Z', projectId: 'p', hours: 1 },
        { designerUid: 'end', date: '2026-03-10T00:00:00.000Z', projectId: 'p', hours: 2 },
        { designerUid: 'end', date: '2026-03-02T00:00:00.000Z', projectId: 'p', hours: 1 },
        { designerUid: 'end', date: '2026-03-02T00:00:00.000Z', projectId: 'p', hours: 2 },
        { designerUid: 'end', date: '2026-03-09T00:00:00.000Z', projectId: 'p2', hours: 3 },
        { designerUid: 'old-id', designerEmail: 'future@example.test', date: '2026-03-05T00:00:00.000Z', projectId: 'p', hours: 3 },
        { designerUid: 'start', date: '2026-02-28T00:00:00.000Z', projectId: 'p', hours: 100 },
        { designerUid: 'end', date: '2026-03-11T00:00:00.000Z', projectId: 'p', hours: 100 },
        { designerUid: 'before', date: '2026-03-02T00:00:00.000Z', projectId: 'p', hours: 100 },
        { designerUid: 'inactive-start', date: '2026-03-01T00:00:00.000Z', projectId: 'p', hours: 4 },
        { designerUid: 'inactive-future', date: '2026-03-05T00:00:00.000Z', projectId: 'p', hours: 5 },
        { designerUid: 'inactive-no-date', date: '2026-03-02T00:00:00.000Z', projectId: 'p', hours: 100 },
        { designerUid: 'unknown', date: '2026-03-02T00:00:00.000Z', projectId: 'p', hours: 1 }
    ];
    context.db = { collection: () => ({ where: () => ({ get: async () => ({ docs: users.map(user => ({
        id: user.uid, data: () => user
    })) }) }) }) };
    let apiCalls = 0;
    context.apiCall = async endpoint => {
        apiCalls++;
        return endpoint === 'projects'
            ? { success: true, data: [{ id: 'p', projectNumber: 'P-1', projectName: 'Bridge', clientCompany: 'Client' }, { id: 'p2', projectNumber: 'P-2', projectName: 'Depot' }] }
            : { success: true, data: entries };
    };
    const previousSheets = sheets.length;
    await context.downloadDesignerDateRangeReport();
    assert.equal(sheets.length, previousSheets + 2);
    const rangeSummary = sheets[previousSheets].sheet.data;
    const rangeDetails = sheets[previousSheets + 1].sheet.data;
    assert.deepEqual(Array.from(rangeSummary[2]), ['#', 'Name', 'Email', 'Total Hours', 'Weeks Active', 'Avg/Week', 'Avg/Day', 'Projects', 'Days Worked']);
    assert.equal(rangeSummary.find(row => row[1] === 'Start')[3], 1);
    assert.deepEqual(Array.from(rangeSummary.find(row => row[1] === 'End').slice(3)), [8, 2, 4, 2.67, 2, 3]);
    assert.equal(rangeSummary.find(row => row[1] === 'Future')[3], 3);
    assert.equal(rangeSummary.find(row => row[1] === 'Inactive Start')[3], 4);
    assert.equal(rangeSummary.find(row => row[1] === 'Inactive End')[3], 0);
    assert.equal(rangeSummary.find(row => row[1] === 'Inactive Future')[3], 5);
    assert.deepEqual(Array.from(rangeSummary.find(row => row[1] === 'No Hours').slice(3)), [0, 0, 0, 0, 0, 0]);
    assert.equal(rangeSummary.find(row => row[0] === 'TOTAL')[3], 21);
    assert.ok(!rangeSummary.some(row => ['Before', 'Later', 'Inactive No Date', 'Inactive Before', 'Suspended'].includes(row[1])));
    assert.equal(rangeDetails.filter(row => ['P-1', 'P-2'].includes(row[2])).reduce((sum, row) => sum + row[6], 0), 21);
    assert.match(reportElements.designerReportStatus.textContent, /1 unmatched/);
    assert.match(JSON.stringify(rangeSummary), /1 timesheet entries/);
    reportElements.designerReportFrom.value = '2026-03-11';
    await context.downloadDesignerDateRangeReport();
    assert.equal(apiCalls, 2, 'Invalid range does not make API requests');
    assert.match(reportElements.designerReportStatus.textContent, /valid date range/);
    assert.equal(reportElements.designerReportDownload.disabled, false);
    users.push({ uid: 'december-leaver', name: 'December Leaver', status: 'inactive', leavingDate: '2026-12-14' });
    entries.push({ designerUid: 'december-leaver', date: '2026-11-15T00:00:00.000Z', projectId: 'p', hours: 7 });
    reportElements.designerReportFrom.value = '2026-11-10';
    reportElements.designerReportTo.value = '2026-11-20';
    const novemberSheet = sheets.length;
    await context.downloadDesignerDateRangeReport();
    assert.equal(sheets[novemberSheet].sheet.data.find(row => row[1] === 'December Leaver')[3], 7);
    reportElements.designerReportFrom.value = '2026-03-01';
    reportElements.designerReportTo.value = '2026-03-10';
    context.apiCall = async () => { throw new Error('Backend unavailable'); };
    const sheetCount = sheets.length;
    await context.downloadDesignerDateRangeReport();
    assert.equal(sheets.length, sheetCount);
    assert.match(reportElements.designerReportStatus.textContent, /Backend unavailable/);
    assert.equal(reportElements.designerReportDownload.disabled, false);
    console.log('Designer management and report tests passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
