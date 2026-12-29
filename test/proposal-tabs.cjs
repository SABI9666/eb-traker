const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'public', 'app1.js'), 'utf8');
const code = source.slice(source.indexOf("        let currentProposalFilter = 'all'"), source.indexOf("        let currentFilter = 'all'"));
const rows = [
    { id: 'w', projectName: 'Won job', clientCompany: 'A', status: 'won' },
    { id: 'd', projectName: 'Draft job', clientCompany: 'B', status: 'draft' },
    { id: 'a', projectName: 'Approved job', clientCompany: 'C', status: 'approved' },
    { id: 's', projectName: 'Submitted job', clientCompany: 'D', status: 'submitted_to_client', pricing: { projectNumber: 'P1' } },
    { id: 'l', projectName: 'Lost job', clientCompany: 'E', status: 'lost' }
];

function setup(role) {
    const main = { innerHTML: '' };
    const context = vm.createContext({
        console: { log() {} }, currentUserRole: role, currentUser: { uid: 'user' },
        document: { getElementById: () => main }, formatDate: () => '',
        renderDashboardAnnouncements: () => '', getProposalAllocationButton: () => '',
        rows
    });
    vm.runInContext(code, context);
    vm.runInContext('function showProposals() { renderProposals(rows); }', context);
    context.renderProposals(rows);
    return { context, main };
}

test('tabs separate won proposals from all other statuses for each role', () => {
    for (const role of ['bdm', 'estimator', 'coo', 'director']) {
        const { context, main } = setup(role);
        assert.match(main.innerHTML, /All Other Proposals \(4\)/);
        assert.match(main.innerHTML, /Won Proposals \(1\)/);
        assert.match(main.innerHTML, /id="proposal-panel-won"[^>]*hidden/);
        const other = main.innerHTML.split('id="proposal-panel-other"')[1].split('id="proposal-panel-won"')[0];
        assert.match(other, /Draft job/);
        assert.match(other, /Approved job/);
        assert.match(other, /Submitted job/);
        assert.doesNotMatch(other, /Won job/);
        context.selectProposalTab('won');
        assert.match(main.innerHTML, /id="proposal-panel-other"[^>]*hidden/);
        assert.doesNotMatch(main.innerHTML, /id="proposal-panel-won"[^>]*hidden/);
        assert.match(main.innerHTML.split('id="proposal-panel-won"')[1], /Won job/);
    }
});

test('status filters select their corresponding tab and incompatible filters reset on tab switch', () => {
    const { context, main } = setup('director');
    context.filterProposals('project_won');
    assert.match(main.innerHTML, /id="proposal-tab-won"[^>]*aria-selected="true"/);
    assert.match(main.innerHTML, /Won Proposals \(1\)/);
    context.selectProposalTab('other');
    assert.equal(vm.runInContext('currentProposalFilter', context), 'all');
    assert.match(main.innerHTML, /All Other Proposals \(4\)/);
    context.filterProposals('project_lost');
    assert.match(main.innerHTML, /id="proposal-tab-other"[^>]*aria-selected="true"/);
    assert.match(main.innerHTML, /All Other Proposals \(1\)/);
    context.selectProposalTab('won');
    assert.equal(vm.runInContext('currentProposalFilter', context), 'all');
    assert.match(main.innerHTML, /Won Proposals \(1\)/);
});

test('newly visible approved and submitted proposals do not gain inappropriate actions', () => {
    for (const role of ['estimator', 'director']) {
        const { main } = setup(role);
        const approved = main.innerHTML.split('<strong>Approved job</strong>')[1].split('</div>\n    ')[0];
        const submitted = main.innerHTML.split('<strong>Submitted job</strong>')[1].split('</div>\n    ')[0];
        assert.doesNotMatch(approved, /Add Estimation|Set Quote|showApproveModal/);
        assert.doesNotMatch(submitted, /Add Estimation|Set Quote|showApproveModal/);
    }
    const { context, main } = setup('director');
    context.filterProposals('pending_approval');
    assert.doesNotMatch(main.innerHTML, /Submitted job/);
});

test('empty tabs and keyboard navigation remain usable', () => {
    const { context, main } = setup('bdm');
    context.renderProposals([]);
    assert.match(main.innerHTML, /All Other Proposals \(0\)/);
    assert.match(main.innerHTML, /Won Proposals \(0\)/);
    assert.match(main.innerHTML, /No won proposals found for this filter/);
    let prevented = false;
    main.focus = () => { main.focused = true; };
    context.handleProposalTabKey({ key: 'ArrowRight', preventDefault() { prevented = true; } });
    assert.equal(prevented, true);
    assert.equal(main.focused, true);
    assert.equal(vm.runInContext('currentProposalTab', context), 'won');
});
