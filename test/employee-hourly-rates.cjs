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
        this.style = {};
        this.disabled = false;
        this.className = '';
    }
    set innerHTML(value) {
        this.html = value;
        this.rows = new Element();
        this.status = new Element();
    }
    get innerHTML() { return this.html; }
    querySelector(selector) {
        if (selector === '#employeeRateRows') return this.rows;
        if (selector === '#employeeRateStatus') return this.status;
        return null;
    }
    setAttribute(name, value) { this.attributes[name] = value; }
    addEventListener(name, callback) { this[name] = callback; }
    appendChild(child) { this.children.push(child); }
    append(...children) { this.children.push(...children); }
}

(async () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'public', 'app2.js'), 'utf8');
    const start = source.indexOf('function updateDesignerStatus(');
    const end = source.indexOf('// SECTION 2: DESIGNER SELF-VIEW', start);
    assert.ok(start >= 0 && end > start);

    const main = new Element();
    let request;
    let failSave = false;
    const context = {
        window: {},
        console,
        Date: class extends Date {
            constructor(...args) { super(...(args.length ? args : ['2026-03-01T12:00:00Z'])); }
        },
        currentUserRole: 'coo',
        document: { getElementById: () => main, createElement: () => new Element() },
        setActiveNav: () => {},
        apiCall: async (endpoint, options) => {
            request = { endpoint, options };
            if (failSave) throw new Error('Rejected');
            if (endpoint === 'users?includeInactive=true') return { success: true, data: [
                { uid: 'u1', name: 'Alice', email: 'alice@example.test', role: 'designer', status: 'active', hourlyRate: 250 },
                { uid: 'u2', name: 'Bob', email: 'bob@example.test', role: 'hr', leavingDate: '2026-02-28' }
            ] };
            return { success: true };
        },
        showDesignerWeeklyAnalytics: () => {}
    };

    vm.createContext(context);
    vm.runInContext(source.slice(start, end), context);

    await context.showEmployeeHourlyRates();
    assert.equal(main.rows.children.length, 2);
    assert.match(main.html, /Employee Management/);
    const aliceInput = main.rows.children[0].children[3].children[0];
    const aliceStatus = main.rows.children[0].children[3].children[1];
    const dateInput = main.rows.children[0].children[4].children[0];
    const dateStatus = main.rows.children[0].children[4].children[1];
    const badge = main.rows.children[0].children[5].children[0];
    const leftBadge = main.rows.children[1].children[5].children[0];
    assert.equal(aliceInput.value, '250');
    assert.equal(badge.textContent, 'Active');
    assert.equal(leftBadge.textContent, 'Left');

    dateInput.value = '2026-03-01';
    await dateInput.change();
    assert.deepEqual(JSON.parse(request.options.body), { leavingDate: '2026-03-01' });
    assert.equal(badge.textContent, 'Active', 'Leaving date is inclusive');
    assert.equal(dateStatus.textContent, 'Saved');
    dateInput.value = '2026-02-28';
    await dateInput.change();
    assert.equal(badge.textContent, 'Left');
    dateInput.value = '2026-03-02';
    await dateInput.change();
    assert.equal(badge.textContent, 'Active');
    dateInput.value = '';
    await dateInput.change();
    assert.deepEqual(JSON.parse(request.options.body), { leavingDate: null });
    assert.equal(badge.textContent, 'Active');
    failSave = true;
    dateInput.value = '2026-02-28';
    await dateInput.change();
    assert.equal(dateInput.value, '');
    assert.equal(badge.textContent, 'Active');
    assert.match(dateStatus.textContent, /Failed to save/);
    failSave = false;

    aliceInput.value = '275.50';
    await context.saveEmployeeHourlyRate('u1', aliceInput, aliceStatus);
    assert.equal(request.endpoint, 'users?uid=u1');
    assert.deepEqual(JSON.parse(request.options.body), { hourlyRate: 275.5 });
    assert.equal(aliceInput.defaultValue, '275.50');
    assert.equal(aliceStatus.textContent, 'Saved');

    aliceInput.value = '';
    await context.saveEmployeeHourlyRate('u1', aliceInput, aliceStatus);
    assert.deepEqual(JSON.parse(request.options.body), { hourlyRate: null });
    assert.equal(aliceStatus.textContent, 'Saved');

    failSave = true;
    aliceInput.value = '300';
    await context.saveEmployeeHourlyRate('u1', aliceInput, aliceStatus);
    assert.equal(aliceInput.value, '');
    assert.equal(aliceStatus.textContent, 'Failed to save');
    assert.equal(aliceInput.disabled, false);

    failSave = false;
    for (const role of ['director', 'coo', 'accounts']) {
        context.currentUserRole = role;
        await context.showEmployeeHourlyRates();
        assert.equal(main.rows.children.length, 2, `${role} can load employee rates`);
        assert.equal(request.endpoint, 'users?includeInactive=true');
        const roleDate = main.rows.children[1].children[4].children[0];
        const roleRate = main.rows.children[1].children[3].children[0];
        assert.equal(roleDate.value, '2026-02-28');
        assert.equal(roleDate.readOnly, role === 'accounts');
        assert.equal(typeof roleDate.change, role === 'accounts' ? 'undefined' : 'function');
        assert.equal(typeof roleRate.change, 'function');
        if (role === 'accounts') assert.match(main.html, /Leaving dates are read-only/);
    }

    context.currentUserRole = 'hr';
    main.innerHTML = '<unchanged>';
    await context.showEmployeeHourlyRates();
    assert.equal(main.innerHTML, '<unchanged>');

    console.log('employee hourly rates test passed');
})().catch(error => {
    console.error(error);
    process.exit(1);
});
