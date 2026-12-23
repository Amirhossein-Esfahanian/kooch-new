'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const root = document.documentElement;
  const originals = window.KOOCH_PREVIEW_NAV;
  const icons = window.KOOCH_PREVIEW_ICONS;
  const nav = originals.map(x => ({...x, icon: {...x.icon}}));
  const fa = new Intl.NumberFormat('fa-IR', {useGrouping:false});
  const faRate = new Intl.NumberFormat('fa-IR');
  const rooms = [
    {id:'double',name:'Double Room',physical:4,rate:6000},
    {id:'second',name:'تست دوم',physical:3,rate:7000},
    {id:'third',name:'نوع سوم',physical:4,rate:6500}
  ];
  const months = ['فروردین','اردیبهشت','خرداد','تیر','مرداد','شهریور','مهر','آبان','آذر','دی','بهمن','اسفند'];
  const weekdays = ['شنبه','یکشنبه','دوشنبه','سه‌شنبه','چهارشنبه','پنجشنبه','جمعه'];
  const selected = new Set();
  const state = {active:'properties',theme:'light',collapsed:matchMedia('(max-width:660px)').matches,opacity:28,size:24,style:'light',draw:true,width:280,view:'calendar',year:1405,month:9,reservations:true,query:''};
  const prefs = {theme:'light',opacity:28,size:24,style:'light',draw:true,width:280};
  const iconPath = (name, style=state.style) => 'assets/icons/' + (style === 'glass' ? '' : style + '/') + name + '.svg';
  const create = (tag, cls, content) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (content !== undefined) node.textContent = content;
    return node;
  };
  const SVG_NS='http://www.w3.org/2000/svg';
  const svgNode=(tag,attrs={})=>{
    const el=document.createElementNS(SVG_NS,tag);
    for(const [name,value] of Object.entries(attrs))el.setAttribute(name,String(value));
    return el;
  };
  function renderNavIcon(entry){
    const name=entry.icon[state.style];
    const img=create('img','nav-icon');
    img.alt='';img.src=iconPath(name);
    const definition=state.style==='light'&&window.KOOCH_DRAW_ICONS[name];
    if(!definition)return img;
    const container=create('span','nav-icon draw-icon');
    container.setAttribute('aria-hidden','true');
    img.className='draw-base';
    const overlay=svgNode('svg',{viewBox:definition.viewBox,class:'draw-overlay','aria-hidden':'true',focusable:'false'});
    const defs=svgNode('defs');
    const maskId='kooch-draw-mask-'+entry.id;
    const mask=svgNode('mask',{id:maskId,maskUnits:'userSpaceOnUse',maskContentUnits:'userSpaceOnUse',x:0,y:0,width:640,height:640,'mask-type':'alpha'});
    for(const trace of definition.traces){
      const path=svgNode('path',{d:trace.d,fill:'none',stroke:'#fff','stroke-width':trace.width,'stroke-linecap':'round','stroke-linejoin':'round',pathLength:1,class:'draw-trace'});
      path.style.setProperty('--draw-start',trace.delay);
      path.style.setProperty('--draw-span',trace.duration);
      mask.append(path);
    }
    defs.append(mask);overlay.append(defs);
    const artwork=svgNode('g',{mask:'url(#'+maskId+')',fill:'#212121'});
    for(const d of definition.paths)artwork.append(svgNode('path',{d}));
    overlay.append(artwork);
    container.append(img,overlay);
    return container;
  }
  function renderNav(){
    const navEl = $('navigation');
    navEl.replaceChildren();
    for(const entry of nav){
      if(state.query && !entry.label.includes(state.query)) continue;
      const button = create('button','menu-item'+(entry.id===state.active?' is-active':''));
      button.type='button';
      button.dataset.item=entry.id;
      button.title=entry.label;
      button.setAttribute('aria-label',entry.label);
      if(entry.id===state.active) button.setAttribute('aria-current','page');
      button.append(renderNavIcon(entry),create('span','menu-label',entry.label));
      button.addEventListener('click',()=>{
        state.active=entry.id;
        state.query='';
        $('menu-search').value='';
        renderNav();
        renderPage();
        if(matchMedia('(max-width:660px)').matches){state.collapsed=true;applyPreferences();}
      });
      navEl.append(button);
    }
    if(!navEl.childElementCount) navEl.append(create('p','no-results','نتیجه‌ای پیدا نشد.'));
  }
  function renderPage(){
    const current=nav.find(x=>x.id===state.active);
    const isCalendar=state.active==='properties';
    $('calendar-panel').hidden=!isCalendar;
    $('other-page').hidden=isCalendar;
    $('back-btn').hidden=!isCalendar;
    $('page-title').textContent=isCalendar?'قیمت‌گذاری اتاق‌ها':current.label;
    if(isCalendar){
      $('breadcrumb').textContent='پنل مدیریت / اقامتگاه‌ها / Fin Garden Boutique Stay / قیمت‌گذاری';
      $('page-description').textContent='مدیریت قیمت روزانه اتاق‌ها در بستر مدیریت';
      renderCalendar();
    }else{
      $('breadcrumb').textContent='پنل مدیریت / '+current.label;
      $('page-description').textContent='';
      $('other-heading').textContent=current.label;
      $('empty-icon').src=iconPath(current.icon[state.style]);
    }
  }
  function applyPreferences(){
    root.dataset.theme=state.theme;
    root.dataset.collapsed=String(state.collapsed);
    root.dataset.iconStyle=state.style;
    root.dataset.drawAnimation=String(state.draw);
    $('draw-animation').checked=state.draw;
    root.style.setProperty('--art-opacity',state.opacity/100);
    root.style.setProperty('--icon-size',state.size+'px');
    root.style.setProperty('--sidebar-width',state.width+'px');
    $('theme-toggle').setAttribute('aria-label',state.theme==='dark'?'تغییر تم به روشن':'تغییر تم به تیره');
    $('sidebar-toggle').setAttribute('aria-expanded',String(!state.collapsed));
    $('sidebar').inert=matchMedia('(max-width:660px)').matches&&state.collapsed;
    $('art-opacity').value=state.opacity;
    $('art-value').textContent=fa.format(state.opacity)+'٪';
    $('icon-size').value=state.size;
    $('icon-style').value=state.style;
    $('quick-icon-style').value=state.style;
    $('sidebar-width').value=state.width;
  }
  const persianCalendar = new Intl.DateTimeFormat('en-US-u-ca-persian',{year:'numeric',month:'numeric',day:'numeric',timeZone:'UTC'});
  const cachedMonths=new Map();
  function monthInfo(year,month){
    const key=year+'-'+month;
    if(cachedMonths.has(key)) return cachedMonths.get(key);
    // Find the actual Jalali month in a Gregorian year without extra dependencies.
    let first=null, days=0;
    for(let d=new Date(Date.UTC(year+621,2,18)),stop=new Date(Date.UTC(year+622,3,1));d<stop;d=new Date(d.getTime()+86400000)){
      const p=Object.fromEntries(persianCalendar.formatToParts(d).map(x=>[x.type,x.value]));
      if(+p.year===year&&+p.month===month){
        if(!first) first=d;
        days=Math.max(days,+p.day);
      }else if(first) break;
    }
    const result={days:days||30,offset:first?(first.getUTCDay()+1)%7:0};
    cachedMonths.set(key,result);
    return result;
  }
  function isPast(day){return state.year<1405||(state.year===1405&&(state.month<9||(state.month===9&&day<28)));}
  function data(room,index,day){
    const past=isPast(day);
    const capacity=(day+index)%7===0?0:Math.min(room.physical, 1+(day*3+index*2)%room.physical);
    const rate=(index===2&&day<14)?null:room.rate+(day%7===0?500:0);
    const reservations=Math.max(0,room.physical-capacity-((day+index)%3));
    return {past,capacity,rate,reservations};
  }
  function dayButton(room,index,day){
    const d=data(room,index,day);
    const key=room.id+':'+day;
    const b=create('button','day '+(d.past?'past':d.capacity===0?'zero':'available')+(selected.has(key)?' selected':''));
    b.type='button';
    b.disabled=d.past;
    b.dataset.day=String(day);
    b.dataset.room=room.id;
    b.setAttribute('aria-label',room.name+'، '+fa.format(day)+' '+months[state.month-1]+'، ظرفیت '+fa.format(d.capacity)+'، نرخ '+(d.rate===null?'تعریف نشده':faRate.format(d.rate*1000)+' تومان'));
    b.setAttribute('aria-pressed',String(selected.has(key)));
    const dayNum=create('span','day-number',fa.format(day));
    const rate=create('span','day-rate',d.rate===null?'—':faRate.format(d.rate));
    const cap=create('span','day-capacity',fa.format(d.capacity)+'/'+fa.format(room.physical));
    b.append(dayNum,rate,cap);
    if(d.capacity>0) b.append(create('span','day-bolt','ϟ'));
    const dots=create('span','res-dots');
    dots.setAttribute('aria-hidden','true');
    for(let n=0;n<d.reservations;n++) dots.append(create('i'));
    b.append(dots);
    b.addEventListener('click',()=>{
      if(selected.has(key))selected.delete(key);else selected.add(key);
      b.classList.toggle('selected',selected.has(key));
      b.setAttribute('aria-pressed',String(selected.has(key)));
      updateSelection();
    });
    return b;
  }
  function updateSelection(){
    $('selection-footer').hidden=selected.size===0;
    $('selection-count').textContent=fa.format(selected.size)+' اتاق/روز انتخاب شده';
  }
  function renderCalendar(){
    $('month-label').textContent=months[state.month-1]+' '+fa.format(state.year);
    const content=$('calendar-content');
    content.replaceChildren();
    content.className='calendar-content'+(state.view==='calendar'?'':' table-view')+(state.reservations?'':' hide-reservations');
    const info=monthInfo(state.year,state.month);
    if(state.view==='calendar'){
      rooms.forEach((room,index)=>{
        const card=create('article','room-card');
        const header=create('div','room-title');
        const all=create('button','text-btn','انتخاب همه');
        all.type='button';
        all.setAttribute('aria-label','انتخاب همه روزهای قابل ویرایش '+room.name);
        all.addEventListener('click',()=>{
          const keys=Array.from({length:info.days},(_,i)=>i+1).filter(d=>!isPast(d)).map(d=>room.id+':'+d);
          const every=keys.every(k=>selected.has(k));
          keys.forEach(k=>every?selected.delete(k):selected.add(k));
          renderCalendar();
        });
        header.append(create('strong','',room.name),all);
        const week=create('div','week-grid');
        weekdays.forEach(w=>week.append(create('div','weekday',w)));
        const days=create('div','days-grid');
        for(let i=0;i<info.offset;i++)days.append(create('div','day empty'));
        for(let day=1;day<=info.days;day++)days.append(dayButton(room,index,day));
        while(days.childElementCount%7)days.append(create('div','day empty'));
        card.append(header,week,days);
        content.append(card);
      });
    }else{
      const table=create('table','data-table');
      const head=create('thead');
      const tr=create('tr');
      tr.append(create('th','',state.view==='horizontal'?'اتاق / روز':'تاریخ'));
      if(state.view==='horizontal'){
        for(let d=1;d<=info.days;d++)tr.append(create('th','',fa.format(d)));
        head.append(tr); table.append(head);
        const body=create('tbody');
        rooms.forEach((room,i)=>{
          const row=create('tr');row.append(create('th','room-name',room.name));
          for(let d=1;d<=info.days;d++){const td=create('td');td.append(dayButton(room,i,d));row.append(td);}
          body.append(row);
        });table.append(body);
      }else{
        rooms.forEach(room=>tr.append(create('th','',room.name)));
        head.append(tr);table.append(head);
        const body=create('tbody');
        for(let d=1;d<=info.days;d++){
          const row=create('tr');row.append(create('th','',fa.format(d)+' '+months[state.month-1]));
          rooms.forEach((room,i)=>{const td=create('td');td.append(dayButton(room,i,d));row.append(td);});
          body.append(row);
        }table.append(body);
      }
      content.append(table);
    }
    updateSelection();
  }
  function moveMonth(delta){
    state.month+=delta;
    if(state.month===13){state.month=1;state.year++;}
    if(state.month===0){state.month=12;state.year--;}
    selected.clear();renderCalendar();
  }
  function showDialog(title,message){
    $('dialog-title').textContent=title;
    $('dialog-body').textContent=message;
    $('demo-dialog').showModal();
  }
  $('sidebar-toggle').addEventListener('click',()=>{state.collapsed=!state.collapsed;applyPreferences();});
  $('theme-toggle').addEventListener('click',()=>{state.theme=state.theme==='light'?'dark':'light';applyPreferences();});
  $('preview-toggle').addEventListener('click',()=>{
    const el=$('preview-settings');
    el.hidden=!el.hidden;
    $('preview-toggle').setAttribute('aria-expanded',String(!el.hidden));
    if(!el.hidden)el.scrollIntoView({block:'nearest'});
  });
  $('menu-search').addEventListener('input',e=>{state.query=e.target.value.trim();if(state.collapsed){state.collapsed=false;applyPreferences();}renderNav();});
  $('art-opacity').addEventListener('input',e=>{state.opacity=Number(e.target.value);applyPreferences();});
  $('icon-size').addEventListener('change',e=>{state.size=Number(e.target.value);applyPreferences();});
  $('draw-animation').addEventListener('change',e=>{state.draw=e.target.checked;applyPreferences();});
  function changeStyle(style){
    if(!Object.hasOwn(icons,style)) return;
    state.style=style;
    applyPreferences();renderNav();renderIconOption();
    const current=nav.find(x=>x.id===state.active);
    $('empty-icon').src=iconPath(current.icon[state.style]);
  }
  $('icon-style').addEventListener('change',e=>changeStyle(e.target.value));
  $('quick-icon-style').addEventListener('change',e=>changeStyle(e.target.value));
  $('sidebar-width').addEventListener('change',e=>{state.width=Number(e.target.value);applyPreferences();});
  $('reset-preview').addEventListener('click',()=>{Object.assign(state,prefs);nav.forEach((n,i)=>n.icon={...originals[i].icon});renderNav();renderIconOption();applyPreferences();renderPage();});
  $('prev-month').addEventListener('click',()=>moveMonth(-1));
  $('next-month').addEventListener('click',()=>moveMonth(1));
  $('show-reservations').addEventListener('change',e=>{state.reservations=e.target.checked;$('calendar-content').classList.toggle('hide-reservations',!state.reservations);});
  $('clear-selection').addEventListener('click',()=>{selected.clear();renderCalendar();});
  document.querySelectorAll('.view-button').forEach(button=>button.addEventListener('click',()=>{
    state.view=button.dataset.view;
    document.querySelectorAll('.view-button').forEach(b=>{b.classList.toggle('is-active',b===button);b.setAttribute('aria-pressed',String(b===button));});
    renderCalendar();
  }));
  $('back-btn').addEventListener('click',()=>showDialog('ویرایش اقامتگاه','این نسخه برای بررسی ظاهر ناوبار ساخته شده و به پرونده واقعی اقامتگاه متصل نیست.'));
  $('bulk-btn').addEventListener('click',()=>showDialog('قیمت‌گذاری گروهی','عملیات ذخیره در این پیش‌نمایش غیرفعال است؛ هیچ قیمت یا ظرفیتی ثبت نمی‌شود.'));
  $('history-btn').addEventListener('click',()=>showDialog('سوابق تغییر قیمت','این نمونه داده‌های آزمایشی دارد و تاریخچه واقعی متصل نیست.'));
  $('rules-btn').addEventListener('click',()=>showDialog('قوانین قیمت مهمانان','پیش‌نمایش ظاهری؛ قوانین واقعی از پروژه اصلی خوانده نمی‌شوند.'));
  $('dialog-close').addEventListener('click',()=>$('demo-dialog').close());
  $('dialog-ok').addEventListener('click',()=>$('demo-dialog').close());
  $('return-calendar').addEventListener('click',()=>{state.active='properties';renderNav();renderPage();});
  for(const entry of nav){const option=create('option','',entry.label);option.value=entry.id;$('mapping-menu').append(option);}
  function renderIconOption(){
    const field=$('mapping-icon');field.replaceChildren();
    for(const icon of icons[state.style]){const option=create('option','',icon);option.value=icon;field.append(option);}
    const entry=nav.find(n=>n.id===$('mapping-menu').value);
    field.value=entry.icon[state.style];
  }
  $('mapping-menu').addEventListener('change',renderIconOption);
  $('apply-icon').addEventListener('click',()=>{
    const entry=nav.find(n=>n.id===$('mapping-menu').value);
    const name=$('mapping-icon').value;
    if(!icons[state.style].includes(name))return;
    entry.icon[state.style]=name;
    renderNav();renderPage();
  });
  const narrow=matchMedia('(max-width:660px)');
  narrow.addEventListener('change',e=>{state.collapsed=e.matches;applyPreferences();});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&narrow.matches&&!state.collapsed&&!$('demo-dialog').open){state.collapsed=true;applyPreferences();$('sidebar-toggle').focus();}});
  document.querySelector('.main').addEventListener('click',e=>{if(narrow.matches&&!state.collapsed&&!$('sidebar-toggle').contains(e.target)){state.collapsed=true;applyPreferences();}});
  applyPreferences();renderIconOption();renderNav();renderPage();
})();
