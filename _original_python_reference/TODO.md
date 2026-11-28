# QA Center - TestRail Completo
Plano aprovado: Tornar 100% igual TestRail com todas funções.

## ✅ 1. SEARCH & AUDIT (Current)
- [x] search_files: urls hardcoded, forms, missing params
- [x] read_file: base.html, projects.html, overview, repository, layout.html
- [x] Confirmed: Blueprint /qa-center/, url_for('qacenter_v2.xxx') mostly correct

## 🔄 2. BASE STRUCTURE (Priority 1)
- [ ] base.html: Consistent header/nav com project chip, tabs sidebar
- [ ] layout.html: Merge/remove redundancy 
- [ ] Global: Flash messages, breadcrumbs, CSS responsive

## 🧪 3. CORE PAGES (Priority 2)
- [ ] projects.html: Lista projetos + create/import planner
- [ ] project_overview.html: Stats, timeline chart, recent runs/milestones
- [ ] repository.html: Suites/sections tree, filters, CSV import/export, create case
- [ ] case_detail.html: Editor steps, attachments, history, links
- [ ] runs.html: Lista runs, create run form
- [ ] run_detail.html: Table execução, filters, public share link
- [ ] run_mode.html: Modo fullscreen execução case-by-case
- [ ] plans.html: Test plans, bulk create runs
- [ ] milestones.html: Timeline milestones
- [ ] reports.html: Status pie, timeline, compare runs
- [ ] admin.html: Members, custom fields/statuses, templates, configs

## 📊 4. TESTRAIL FEATURES (Priority 3 - Completo)
- [ ] CSV Import/Export cases com steps (steps_blob parsing)
- [ ] Attachments: Cases + Run results 
- [ ] Case history + links related cases
- [ ] Run sharing public/token
- [ ] Custom statuses/fields per project
- [ ] Test templates
- [ ] Configurations/groups
- [ ] Bulk operations
- [ ] Saved views/filters
- [ ] Planner integration (import projects)
- [ ] Progress bars, status colors, charts (Chart.js)

## 🧰 5. UX/POLISH (Priority 4)
- [ ] Mobile responsive
- [ ] Keyboard shortcuts
- [ ] Drag-drop reordenação suites/sections
- [ ] Empty states
- [ ] Loading spinners
- [ ] Confirm dialogs delete
- [ ] JS: Steps builder, tree expand, modals

## ✅ 6. TESTING & COMPLETE
- [ ] Execute: python app.py
- [ ] Test: /qa-center/projects → full flow
- [ ] DB seed sample data if needed
- [ ] attempt_completion

**Next: Complete base.html + key pages → Progress update in TODO.md**

