'use strict';
/* ===== Справочники и константы ===== */
const BREAKERS=[6,10,16,20,25,32,40,50,63,80,100];
const RCD_ROW=[16,25,40,63,80,100];
const CABLE_AMP={'1.5':10,'2.5':16,'4':25,'6':32,'10':50,'16':63,'25':100,'35':125};
const COSF=1;
const CATALOG=[
 {id:'light',   name:'Освещение',            w:300,  c:'1.5', rcd:30},
 {id:'sock',    name:'Розетки',              w:2200, c:'2.5', rcd:10},
 {id:'sock_k',  name:'Розетки кухни',        w:2500, c:'2.5', rcd:10},
 {id:'hob',     name:'Варочная панель',      w:7000, c:'6',   rcd:10},
 {id:'oven',    name:'Духовой шкаф',         w:3300, c:'2.5', rcd:10},
 {id:'boiler',  name:'Водонагреватель',      w:2000, c:'2.5', rcd:10},
 {id:'washer',  name:'Стиральная машина',    w:2200, c:'2.5', rcd:10},
 {id:'dish',    name:'Посудомоечная машина', w:2200, c:'2.5', rcd:10},
 {id:'fridge',  name:'Холодильник',          w:400,  c:'2.5', rcd:30},
 {id:'ac',      name:'Кондиционер',          w:1500, c:'2.5', rcd:10},
 {id:'floor',   name:'Тёплый пол',           w:1500, c:'2.5', rcd:10},
 {id:'bath',    name:'Гидромассажная ванна', w:3000, c:'6',   rcd:10},
 {id:'sauna',   name:'Электрокамин / сауна', w:6000, c:'6',   rcd:10},
 {id:'pump',    name:'Насос / котёл',        w:1000, c:'2.5', rcd:30},
 {id:'garage',  name:'Гараж / мастерская',   w:3000, c:'2.5', rcd:30},
 {id:'street',  name:'Уличное освещение',    w:300,  c:'1.5', rcd:30},
 {id:'custom',  name:'Свой потребитель',     w:1500, c:'2.5', rcd:30}
];
/* ширины аппаратов в модулях */
const W={in1:1,in2:2,in3:3,in4:4,rn1:2,rn3:3,km2:2,km4:4,spd2:2,spd4:4,pp2:2,pp4:4,
 rcd2:2,rcd4:4,rcbo2:2,rcbo4:4,mcb1:1,mcb2:2,mcb3:3,mcb4:4};
const KM_W={1:1,3:3,5:5};

let P=null; /* текущий проект */
let selDev=null; /* выбранный модуль */
let uid=1; const nid=()=> 'x'+(uid++);

function defaultProject(){
 return {name:'Мой дом',phases:1,kW:15,rowW:24,rows:2,inPoles:4,kmSize:3,rn:1,spd:0,pp:1,
  sources:[],rooms:[],lines:[],devices:[],built:null,autoBuilt:false};
}
function demoProject(){
 const R=(name,wet)=>({id:nid(),name,wet});
 const k=R('Кухня',false),b=R('Санузел',true),s=R('Спальни',false),l=R('Гостиная',false),t=R('Технические',false),o=R('Улица/гараж',false);
 const L=(room,cat,w,c,len,rcd,phase,three)=>{const c0=CATALOG.find(x=>x.id===cat);
  return {id:nid(),room:room.id,cat,w:w!=null?w:c0.w,name:c0.name+(room.name?' — '+room.name:''),c:c||c0.c,len:len!=null?len:10,rcd:rcd||c0.rcd,phase:phase||'auto',...(three?{threePhase:true}:{})};};
 return Object.assign(defaultProject(),{
  name:'Дом в Раевской',phases:3,kW:15,rowW:24,rows:3,inPoles:4,kmSize:3,rn:1,spd:1,pp:1,
  sources:[
   {id:'s1',name:'Генератор',kind:'gen',sw:'manual',scope:'all',kW:6},
   {id:'s2',name:'Инвертор на батареях',kind:'inv',sw:'avr',scope:0,kW:3}
  ],
  rooms:[k,b,s,l,t,o],
  lines:[
   L(k,'sock_k'),L(k,'sock_k'),L(k,'hob',7000,'6',10,10,'auto',true),L(k,'oven'),L(k,'dish'),
   L(b,'boiler'),L(b,'washer'),L(b,'sock'),L(b,'light',null,null,null,10),
   L(s,'sock'),L(s,'light'),L(s,'ac'),L(s,'floor'),
   L(l,'sock'),L(l,'light'),
   L(t,'pump',1000,'2.5',6,30),L(t,'boiler'),
   L(o,'garage'),L(o,'street')
  ]});
}
const roomById=id=>P.rooms.find(r=>r.id===id);
const lineById=id=>P.lines.find(l=>l.id===id);
