import PARTS from './connections.js';
'use strict';
function drawCircuit(){
  const color={sda:'#07836d',scl:'#236dcd',cell:'#a76400',air:'#a76400',arm:'#7953bc',eco:'#7953bc',a:'#7953bc',b:'#7953bc',stby:'#7953bc',ma:'#166164',mb:'#166164',plus:'#ce4d35',vm:'#ce4d35',pack:'#ce4d35',alarm:'#7953bc',led:'#7953bc',logic:'#bc3757',gnd:'#434c57',usb:'#4b5765'};
  const rect=(x,y,w,h,fill,rx=4,stroke='none',extra='')=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" rx="${rx}" stroke="${stroke}" ${extra}/>`;
  const dot=(x,y,r,fill,stroke='none',more='')=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="${stroke}" ${more}/>`;
  const line=(d,c,w=2)=>`<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const t=(x,y,str,size=15,c='#283d43',attr='')=>`<text x="${x}" y="${y}" font-size="${size}" fill="${c}" ${attr}>${str}</text>`;
  const repeat=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join('');
  const label=(x,y,m)=>t(x,y,m,16,'#243a41','font-weight="650" class="labname"');
  const pcb=(x,y,w,h,c,r=8)=>rect(x,y+4,w,h,'#0003',r)+rect(x,y,w,h,c,r,'#18282a60','filter="url(#soft)"');
  const pad=(x,y)=>dot(x,y,5.8,'#edd28a')+dot(x,y,3.4,'#122227');
  const bolt=(x,y)=>dot(x,y,6,'#c9d6da','#596b73')+line(`M${x-3} ${y+3}l6 -6`,'#617476',2);
  const chip=(x,y,w,h,n)=>repeat(n,i=>rect(x-5,y+4+i*(h-7)/n,w+10,3,'#d6d9d9',1))+rect(x,y,w,h,'#1a262a',2,'#121b1c')+dot(x+4,y+5,1.6,'#7d898d');
  function part(id,body,txt=''){
    const p=PARTS.find(p=>p.id===id);
    return `<g class="part" data-part="${id}" role="button" tabindex="0" aria-label="Inspect ${txt||p.name}"><title>${txt||p.name} · Show pins</title>${body}</g>`;
  }
  function wire(id,d,kind=''){
    return `<g class="trace ${kind}" data-net="${id}"><path class="halo" d="${d}"/><path class="conductor" stroke="${color[id]}" d="${d}"/>${kind==='current'?`<path class="flow" d="${d}"/>`:''}</g>`;
  }
  const mark=(x,y,id)=>`<g class="mark" data-net="${id}">${dot(x,y,5,color[id],'#fff','stroke-width="1.5"')}</g>`;
  let out=`<defs>
  <filter id="soft" x="-18%" y="-25%" width="140%" height="155%"><feDropShadow dx="0" dy="4" stdDeviation="4" flood-color="#1f2e38" flood-opacity=".15"/></filter>
  <linearGradient id="steel" x2="1" y2="1"><stop stop-color="#bac5cc"/><stop offset=".37" stop-color="#f4f6f6"/><stop offset=".84" stop-color="#c4cfd4"/><stop offset="1" stop-color="#9eaeb6"/></linearGradient>
  <linearGradient id="tube" x2="0" y2="1"><stop stop-color="#6c828f"/><stop offset=".32" stop-color="#f1f7f8"/><stop offset=".58" stop-color="#c9d6df"/><stop offset="1" stop-color="#778b98"/></linearGradient>
  <linearGradient id="cellSkin" x2="0" y2="1"><stop stop-color="#08735e"/><stop offset=".23" stop-color="#27b693"/><stop offset=".57" stop-color="#11a380"/><stop offset="1" stop-color="#046e5e"/></linearGradient>
  </defs>`;
  out+=wire('ma','M193 226H160V52H108','current')+wire('ma','M193 247H146V73H108')+
    wire('mb','M193 306H151V258H108','current')+wire('mb','M193 327H137V279H108')+
    wire('arm','M438 224H382V52H227V98')+wire('eco','M438 247H365V121H330')+
    wire('a','M438 270H332')+wire('b','M616 247H646V476H350V293H332')+wire('stby','M616 109H638V44H415V316H332')+
    wire('cell','M438 339H391V455H302')+wire('air','M391 339V508H302')+
    wire('alarm','M616 339H686V65H733','hold')+
    wire('scl','M616 132H742V111H855 M742 132V240H855')+
    wire('sda','M616 201H771V132H855 M771 201V263H855')+
    wire('led','M616 270H677V407H764','hold')+
    wire('pack','M814 516H781','current')+wire('plus','M731 516H656 M607 516H582V485H704V367H985V322','current')+
    wire('vm','M896 322V350H689V573H169V380H221V356','current')+
    mark(742,132,'scl')+mark(771,201,'sda')+mark(391,339,'cell');
  function motor(y,n){
    const x=76;
    const spokes=repeat(8,i=>`<g transform="rotate(${45*i})">${rect(-4,-34,8,37,'#ffcd55',3)}${rect(-4,-47,8,5,'#47545c',1)}</g>`);
    const wheel=`<g transform="translate(${x} ${y})"><g id="wheel${n}" class="wheel">${dot(0,0,48,'#1e2a32','#101920')}${repeat(24,i=>`<g transform="rotate(${15*i})">${rect(-3.5,-49,7,6,'#3c4950',1)}</g>`)}${dot(0,0,36,'#ffce54','#f1a929')}${dot(0,0,30,'#815021')}${spokes}${dot(0,0,15,'#e8a02d')}${dot(0,0,10,'#ffdf82')}${dot(0,0,5,'#495865')}${dot(0,-39,3.5,'white')}</g></g>`;
    return part('motors',pcb(43,y-93,66,90,'#efad25',7)+rect(41,y-99,70,38,'url(#steel)',5,'#677682')+rect(49,y-59,53,45,'#ffcf56',5)+rect(107,y-86,10,7,'#af7d29',1)+rect(107,y-65,10,7,'#af7d29',1)+bolt(56,y-49)+bolt(96,y-49)+wheel+label(x,y+71,'Motor '+n)+t(x,y+89,'OFF',13,'#52606a',`id="motor${n}" class="mono"`),'Motor '+n);
  }
  out+=motor(135,'A')+motor(341,'B');
  out+=part('driver',pcb(186,197,155,165,'#116774')+rect(196,206,135,146,'none',4,'#78babe')+
    label(264,187,'TB6612FNG')+t(264,219,'7Semi',13,'#defcf8')+chip(246,242,33,81,12)+t(263,287,'IC',11,'#9fb2b7')+
    [226,247,306,327].map((y,i)=>pad(194,y)+t(218,y+4,['AO1','AO2','BO1','BO2'][i],12,'white')).join('')+
    [270,293,316].map((y,i)=>pad(332,y)+t(305,y+4,['AIN1','BIN1','STBY'][i],11,'white')).join('')+
    pad(221,355)+t(222,346,'VM',11,'white')+pad(301,355)+t(301,346,'GND',11,'white')+
    repeat(4,i=>rect(209+i*10,268,6,14,'#d1c09d',1))+bolt(325,216));
  const button=(x,name,c)=>`<g data-press="${name.toLowerCase()}"><title>${name} button</title>`+rect(x-34,88,68,81,'transparent')+pcb(x-23,95,46,47,'#c7cdd0',5)+rect(x-19,99,38,39,'#273a43',5)+dot(x,118,15,c,'#0004')+dot(x-4,113,5,'#fff3')+label(x,164,name)+'</g>';
  out+=part('buttons',rect(198,89,154,81,'transparent')+button(227,'ARM','#51c8a7')+button(322,'ECO','#ffc14c'));
  function probe(y,id,name){
    return part(id,rect(196,y-36,139,50,'transparent')+rect(201,y-11,109,22,'url(#tube)',10,'#879699')+rect(293,y-12,28,24,'#293741',3)+rect(319,y-7,15,14,'#475963',2)+label(259,y-21,name)+t(362,y-9,'4.7k↑',12,'#8d5703'));
  }
  out+=probe(455,'cell','Cell probe')+probe(508,'air','Air probe');


  out+=part('buzz',pcb(712,25,81,73,'#30434c',7)+dot(752,60,31,'#122026','#0b1518')+dot(752,60,25,'#28363e','#405059')+dot(752,60,8,'#0a1117')+t(764,49,'+',14,'white')+t(752,18,'Buzzer',14,'#263d42','id="alarmLabel" class="labname"')+
  `<g id="alarmWaves" opacity="0">${line('M795 46q14 14 0 28M803 39q21 21 0 42','#d44337',4)}</g>`);
  out+=part('oled',pcb(843,38,201,130,'#1769a1')+
    rect(878,47,157,111,'#061722',5,'#374351')+pad(855,111)+pad(855,132)+pad(855,69)+pad(855,90)+
    label(942,25,'0.96″ OLED')+
    [0,1,2,3].map(i=>t(957,71+24*i,'',16,'#62d5fc',`class="mono" id="screen${i}"`)).join(''));
  out+=part('ina',pcb(843,209,201,118,'#176c90')+label(943,196,'INA219')+pad(855,240)+pad(855,263)+
    t(884,245,'SCL',13,'#fff')+t(884,265,'SDA',13,'#fff')+chip(917,224,36,41,4)+rect(973,229,48,29,'#d9d9d2',2)+rect(978,229,38,29,'#263038',2)+t(997,248,'R100',12,'#fcfff9')+
    [896,985].map((x,i)=>rect(x-26,286,52,41,'#5db278',3,'#176940')+bolt(x,309)+t(x,283,i?'VIN+':'VIN−',13,'#fff')).join(''));
  out+=part('strip',pcb(761,386,283,44,'#202b33',5)+repeat(8,i=>rect(773+i*33,395,25,25,'#edece6',3,'#b0b3b0')+dot(785.5+i*33,407.5,9,'#afbabf','none',`class="pixel" id="led${i}"`))+label(902,451,'WS2812  ·  8 pixels'));
  out+=part('power',pcb(806,482,240,69,'#24363d')+rect(814,492,218,49,'url(#steel)',5)+rect(823,489,201,55,'url(#cellSkin)',6)+t(924,514,'18650  •  3.7 V',17,'#fff')+t(924,534,'2500 mAh',13,'#edfff8')+t(837,524,'+',20,'#fff')+t(1011,524,'−',19,'#fff')+
    pcb(723,482,65,70,'#287664')+chip(740,494,29,45,5)+pad(730,516)+pad(780,516)+label(755,471,'1S BMS')+
    '<g data-press="switch"><title>Source switch</title>'+pcb(603,491,57,52,'#23333d')+rect(612,497,39,40,'#3c5260',3)+rect(615,499,33,19,'#647b86',3,'none','id="rocker"')+t(631,512,'I',13,'white')+t(631,533,'O',11,'white')+label(631,561,'Switch')+'</g>');
  const left=['EN','VP','VN','34','35','32','33','25','26','27','14','12','13','GND','VIN'];
  const right=['23','22','TX','RX','21','19','18','5','17','16','4','2','15','GND','3V3'];
  const nets={'4':'alarm','21':'sda','22':'scl','5':'led','32':'arm','33':'eco','25':'a','18':'b','23':'stby','14':'cell',GND:'gnd','3V3':'logic'};
  const bank=(x,arr,offset)=>arr.map((pin,i)=>{
    const net=nets[pin], y=109+i*23;
    return `<g class="pin" data-net="${net||''}">${pad(x,y)}${net?mark(x,y,net):''}${t(x+offset,y+5,pin,13,net?'#fff':'#95a1a9','class="mono"')}</g>`;
  }).join('');
  out+=part('esp',label(528,37,'ESP32 DEVKIT V1  ·  30 PIN')+
    pcb(427,61,200,409,'#222e36',13)+rect(433,68,188,395,'none',9,'#45545b')+
    bolt(442,80)+bolt(612,80)+bolt(442,454)+bolt(612,454)+
    rect(474,60,105,184,'#223e42',3,'#132128')+
    line('M482 99V72h11v19h11V72h12v19h12V72h11v19h12V72h20v25','#d4b377',3)+
    rect(478,105,97,139,'url(#steel)',3,'#B1BEC3')+
    t(526,141,'ESP32',19,'#4b5e64','font-weight="800"')+t(526,160,'WROOM',13,'#52636b')+
    repeat(6,i=>rect(494+i*11,180,6,6,'#849399',1))+t(526,223,'Wi-Fi    BLE',13,'#52636b')+
    chip(509,300,35,41,8)+t(527,357,'USB-UART',12,'#f1f3f3')+
    repeat(5,i=>rect(485+i*19,261,9,16,'#b4a385',1))+rect(486,294,10,19,'#ba4835',1)+dot(565,299,4,'#6ce7b7')+
    [497,558].map((x,i)=>rect(x-12,374,24,22,'#b8baba',2)+dot(x,385,9,'#202e34')+t(x,412,i?'BOOT':'EN',11,'#fff')).join('')+
    bank(438,left,23)+bank(616,right,-23)+
    rect(504,432,46,45,'url(#steel)',4,'#b0babf')+rect(508,464,38,10,'#48555e',4)+
    wire('usb','M527 476V520')+rect(511,478,32,25,'#42545e',4)+label(527,542,'USB-C'));
  return out;

}
export default drawCircuit;


