/* Project definition training: persisted master data, separate save and activation. */
(() => {
  'use strict';
  const esc=escapeHtml;
  const warehouses=[['WH-MAIN','Main Warehouse'],['WH-SITE','Site Warehouse'],['WH-TOOLS','Tools & Equipment']];
  const defaults=()=>({id:'',name:'',status:'Free',enterprise:'EU2000',currency:'SAR',planning:'Forward',start:today(),finish:'',warehouse:'WH-MAIN',partner:'',pegging:false,planningGroup:'',budget:'Element',control:'Element'});
  function records(){const data=workspace.data();return data.projects ||= [{id:'PRJ-001',name:'Project Site A'},{id:'PRJ-002',name:'Project Site B'},{id:'OPS',name:'Operations'}].map(p=>({...defaults(),...p,status:'Active',partner:'CU-1001'}));}
  let draft=null,selected='',tab='General',error='',started=0;
  const active=()=>records().filter(p=>p.status==='Active');
  function validate(p){
    if(!/^[A-Z0-9][A-Z0-9_-]{0,15}$/.test(p.id))return 'Enter a project code (1–16 letters, numbers, _ or -).';
    if(!p.name.trim())return 'Enter a project description.';
    if(records().some(r=>r.id===p.id&&r.id!==selected))return 'This project code already exists.';
    if(p.enterprise!=='EU2000'||p.currency!=='SAR')return 'Select the configured enterprise unit and currency.';
    if(!warehouses.some(w=>w[0]===p.warehouse))return 'Choose a Priority Supply Warehouse.';
    if(p.planning==='Forward'&&!p.start)return 'Forward planning requires a Start Date.';
    if(p.planning==='Backward'&&!p.finish)return 'Backward planning requires a Finish Date.';
    if(p.start&&p.finish&&p.finish<p.start)return 'Finish Date cannot be before Start Date.';
    if(p.partner&&!state.receivables.customers.some(c=>c.code===p.partner))return 'Choose a valid Sold-to Business Partner.';
    if(p.status==='Active'&&!p.partner)return 'An Active project requires its Sold-to Business Partner definition.';
    if(p.status==='Active'&&p.pegging&&!p.planningGroup)return 'An Active pegged project requires a Planning Group.';
    return '';
  }
  function save(){error=validate(draft);if(error){renderPage();return false;}const saved=records().find(p=>p.id===selected);if(saved)Object.assign(saved,draft);else records().push({...draft});selected=draft.id;workspace.save();renderPage();showToast('Project saved · '+draft.status);return true;}
  function activate(){const saved=records().find(p=>p.id===selected);error=!saved?'Save the project before activation.':JSON.stringify(saved)!==JSON.stringify(draft)?'Save your changes before activation.':validate(saved)||(!saved.partner?'Define a Sold-to Business Partner in Project Business Partners before activation.':saved.pegging&&!saved.planningGroup?'A Planning Group is required when Project Pegging is enabled.':'');if(error){renderPage();return false;}saved.status='Active';draft={...saved};workspace.save();renderPage();showToast('Project activated. Available for project issue orders.');return true;}
  function newProject(){selected='';draft=defaults();tab='General';error='';started++;renderPage();}
  function input(key,type='text',readonly=false){return `<input id="prj-${key}" data-project-field="${key}" type="${type}" value="${esc(draft[key]||'')}" ${readonly?'readonly':''}>`;}
  function select(key,items,disabled=false){return `<select id="prj-${key}" data-project-field="${key}" ${disabled?'disabled':''}>${items.map(([v,label])=>`<option value="${esc(v)}" ${draft[key]===v?'selected':''}>${esc(label)}</option>`).join('')}</select>`;}
  const field=(label,control,help='')=>`<label class="project-field" title="${esc(help||label)}"><span>${label}</span>${control}</label>`;
  const group=(label,html)=>`<fieldset class="project-group"><legend>${label}</legend>${html}</fieldset>`;
  function renderPage(container=document.getElementById('page-projects')){
    if(!container)return;if(!draft){const first=records()[0];draft={...first};selected=first.id;}
    container.innerHTML=workspace.head('Project','tppdm6600m400','Project / Project Definition / Project',`<button class="btn" id="prj-new" type="button">New</button><button class="btn primary" id="prj-save" type="button">Save</button><button class="btn" id="prj-activate" type="button" ${draft.status==='Active'?'disabled':''}>Activate</button><button class="btn" id="prj-guide" type="button">خطوات إنشاء مشروع</button>`)+
      `<div class="project-ident"><strong>${esc(draft.id||'New Project')}</strong><span>${esc(draft.name||'Project Definition')}</span><b>${esc(draft.status)}</b><span>Company 2000 · SAR</span></div>
      <div class="project-message" role="status" ${error?'':'hidden'}>${esc(error)}</div>
      <div class="project-tabs" role="tablist" aria-label="Project details">${['General','Planning','Financial'].map(t=>`<button type="button" role="tab" aria-selected="${tab===t}" data-project-tab="${t}">${t}</button>`).join('')}</div>
      <div class="project-groups" ${tab==='General'?'':'hidden'}>
      ${group('Project',field('Project',input('id','text',!!selected),'كود فريد للمشروع؛ لا يتغير بعد الحفظ')+field('Description',input('name'))+field('Project Status',`<input value="${draft.status}" readonly>`)+field('Hierarchy Type','<input value="Single Project" readonly>'))}
      ${group('Organization',field('Enterprise Unit',select('enterprise',[['EU2000','EU2000 — Practice Enterprise']]))+field('Financial Company','<input value="2000" readonly>')+field('Priority Supply Warehouse',select('warehouse',[['','Select warehouse'],...warehouses]),'المخزن الأساسي لتوريد احتياجات المشروع')+field('Project Type','<input value="External Project" readonly>'))}
      </div>
      <div class="project-groups" ${tab==='Planning'?'':'hidden'}>
      ${group('Scheduling',field('Planning Method',select('planning',[['Forward','Forward'],['Backward','Backward']]))+field('Start Date',input('start','date'))+field('Finish Date',input('finish','date')))}
      ${group('Requirements Planning',field('Project Pegging',`<input id="prj-pegging" data-project-field="pegging" type="checkbox" ${draft.pegging?'checked':''}>`)+field('Planning Group',select('planningGroup',[['','Not specified'],['PG2000','PG2000 — Project Planning']]),'مطلوب للتفعيل عندما يكون Project Pegging مفعلًا'))}
      </div>
      <div class="project-groups" ${tab==='Financial'?'':'hidden'}>
      ${group('Budget and Control',field('Budget by',select('budget',[['Element','Element']]))+field('Control by',select('control',[['Element','Element']]))+field('Project Currency',select('currency',[['SAR','SAR — Saudi Riyal']])))}
      ${group('Project Scope','<p class="project-scope" dir="rtl" lang="ar">التدريب هنا لإنشاء مشروع خارجي مستقل. إعدادات العقود والميزانيات التفصيلية والرسملة والقوالب لها جلسات منفصلة، ولا ينشئها حفظ المشروع.</p>')}
      </div>
      <section class="project-relations"><h2>Project Business Partners <small>tppdm6501m000</small></h2><div class="project-bp">${field('Sold-to Business Partner',select('partner',[['','Select business partner'],...state.receivables.customers.map(c=>[c.code,c.code+' — '+c.name])]),'اربط عميل المشروع قبل التفعيل')}</div></section>
      <details class="project-help"><summary>شرح خطوات إنشاء المشروع</summary><p dir="rtl" lang="ar">New ← أدخل كود ووصف المشروع ← حدد Enterprise Unit ومخزن التوريد ← اضبط التخطيط والتواريخ ← اربط العميل ← Save لحفظ الحالة Free ← Activate لبدء الاستخدام. الحفظ لا يرحّل تكلفة ولا يصرف مخزونًا.</p></details>
      <section class="project-list"><h2>Projects <small>tppdm6100m000</small></h2><div class="ws-table-wrap"><table class="ws-table"><thead><tr><th>Project</th><th>Description</th><th>Status</th><th>Enterprise Unit</th><th>Priority Supply Warehouse</th><th>Sold-to Business Partner</th></tr></thead><tbody>${records().map(p=>`<tr ${p.id===selected?'class="project-selected"':''}><td><button class="project-link" data-project-open="${esc(p.id)}">${esc(p.id)}</button></td><td>${esc(p.name)}</td><td>${esc(p.status)}</td><td>${esc(p.enterprise)}</td><td>${esc(p.warehouse)}</td><td>${esc(p.partner||'—')}</td></tr>`).join('')}</tbody></table></div></section>`;
    container.querySelector('#prj-new').onclick=newProject;container.querySelector('#prj-save').onclick=save;container.querySelector('#prj-activate').onclick=activate;container.querySelector('#prj-guide').onclick=()=>window.lnTutorial.start('project-create');
    container.querySelectorAll('[data-project-field]').forEach(el=>el.addEventListener('input',()=>{draft[el.dataset.projectField]=el.type==='checkbox'?el.checked:el.value;if(el.dataset.projectField==='id')draft.id=el.value.trim().toUpperCase();}));
    container.querySelectorAll('[data-project-tab]').forEach(el=>el.onclick=()=>{tab=el.dataset.projectTab;renderPage();});
    container.querySelectorAll('[data-project-open]').forEach(el=>el.onclick=()=>{selected=el.dataset.projectOpen;draft={...records().find(p=>p.id===selected)};error='';renderPage();});
  }
  window.lnProjects={all:records,active,newProject,save,activate,inspect:()=>({draft:{...draft},selected,started}),valid:()=>!!draft&&!validate(draft)};
  workspace.register('projects','Project','tppdm6600m400',renderPage);
})();
