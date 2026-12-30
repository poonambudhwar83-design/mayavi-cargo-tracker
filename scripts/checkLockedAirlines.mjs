// Air India (098) Activity View baseline updated 2026-11-01 for owner-approved flight/date and re-manifest correction; re-locked at new SHA.
// Working-carrier freeze requested 2026-10-08.
// Cathay Pacific (160): owner explicitly UNLOCKED CX on 2026-11-03 to repair
// repeated upstream 403 and incomplete Booking Status. Preserve source-contract
// checks below and all other airline locks; do not re-lock CX without request.
// Restore the original ZIP Booking Status/browser fallback and lock its exact source hashes.
// Other airlines' parsers remain editable. No airline parser is modified by this check.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { preserveCathayFlight } from '../lib/cathayPreserve.js';

// Saudia (065) re-locked 2026-11-01 on the owner's request after the SV756
// dated live flight-source, RCS expected date and provisional Mail -6h fix.
// Freeze carrier-only parsers, physical-part guards and the verified mail logic;
// other airlines' shared route, dashboard and cron files stay editable.
// Future flight updates remain LIVE; this guards only SOURCE CODE changes.
// The user may explicitly request an unlock for future Saudia fixes.
const locked = Object.freeze({
  // Owner-approved all-carrier source freeze 2026-12-13; live refresh remains enabled.
  'lib/airArabia.js':'fcc0a9ae56f21fbe8eff4b953d92ec29171760b0',
  'lib/airArabiaActivity.js':'fafef2da44d58a607993543f411e45f7056fdb33',
  'lib/airFranceCargoService.js':'8701ac7fef824fc7049a86c52926e1bdc7ed772a',
  'lib/airFranceFlightDate.js':'47176191ffbfd5c2d674a7bb837179b7d6fe2177',
  'lib/airFranceParcels.js':'325ac48cf426c27c4fd766340c6f807cdc944e0f',
  'lib/airIndia.js':'d8c25332cc782ac43442fcc8cab3404a8a53af56',
  'lib/airIndiaOffloadReconcile.js':'ba3186dfc4db9833bfdc934c72ccd207bbb77b45',
  'lib/airIndiaPartLoads.js':'2cf4535b0f8044318d16a56e8eb13c52836b459a',
  'lib/airIndiaScheduleEta.js':'c797817fed46438eca4151a0ba8bbf5956194e06',
  'lib/airIndiaTrackingView.js':'91a931ebbe3e420ca0e8e3504d5107b20894c1ec',
  'lib/atlasAir.js':'7f667d63b9da1f0e3a62401180b719087b79f963',
  'lib/atlasMovement.js':'e7f86f6ce00aa9048697d08207412dc905e87cf5',
  'lib/british.js':'e753b2daa08e76df3cf27f7f497e7e974c857ab3',
  'lib/britishEntry.js':'ac333b5f3a2e8f9e88e3edc3448df049f7efda93',
  'lib/britishArrival.js':'dc2bd7df2769f08610da07e61caca2459f2967b4',
  'lib/britishEntryV2.js':'34c1a99c5021951a41d6101beaee2c45602c75c4',
  'lib/britishWeight.js':'c7a8b09b697d6e6faa5f006b331113367e44d8ba',
  'lib/cathay-browser-fallback.js':'52437c2be64395e710fd41952fd46b7725d7759f',
  'lib/cathay-september-browser-fallback.js':'60fc97c1b2d3d7e2d4dc336b5b7e439801428554',
  'lib/cathay-september.js':'145c387ef68b390d48085a66aba6b5ec84935da3',
  'lib/cathay.js':'9ca984d6d5f1501229572280790b97eec724032b',
  'lib/cathayBookingApi.js':'485be39789730f8394eab1b3bfe9e921a8936404',
  'lib/cathayFinalArrival.js':'dd5df361b50618a6788e0768fffb3dc0b1d19831',
  'lib/cathayPreserve.js':'2f6aa735d66f437ac55063dac7101e4d8d43f55e',
  'lib/cathayRefreshPolicy.js':'aeb81579102801206435a2754537639f3a662df6',
  'lib/cathaySourceMap.js':'fef97c8e686ac51c66184a6bcbe9eb3f591321f8',
  'lib/emirates.js':'da9c39ca37db28a1b8b127b874e6bd7063942166',
  'lib/emiratesEsky.js':'c974abe59a015f40f3c5167480e78af25c56b50d',
  'lib/emiratesSimple.js':'077a20440d5eeaea65878e36113660bc57d995a7',
  'lib/emiratesSimple2.js':'1c92f80bd54f6cbdf63bfd6df79079011b990634',
  'lib/etihad.js':'83f658056460a05ae30905612bbbbf8da6fc5f16',
  'lib/etihadAlternate.js':'c687d030992d8907f65ae9efe02fa0f8548926c8',
  'lib/flydubai.js':'53443d5a067deec5ca95dbeb3f6342f019ecb743',
  'lib/gulfAir.js':'2916c98456cb114cbda50decadf85091cffe30e8',
  'lib/gulfAirChampHistory.js':'8e8c6e6b1d4e00aa8124107e2ff22998a6994219',
  'lib/gulfAirDiagnostics.js':'996afcfc0758d310182069983b9ec090abae46eb',
  'lib/gulfAirParcels.js':'9f7818244210264ceca98d9470c58f1e93eeccaf',
  'lib/gulfAirTrackingMore.js':'1d8cce4ea1950017dd5792871a8e606a94755724',
  'lib/gulfAirTrackingOne.js':'ea8f7921d0332064ad32d53455273dd12ab5bcd2',
  'lib/indigoMovement.js':'4544e4e414499937c29ddd265360a1175f9bf22c',
  'lib/indigo.js':'0258a86ff50761267be5611e0e9d1d57d459d371',
  'lib/klm.js':'f54a2c5e9641da97849397864261e651d0d0da07',
  'lib/klmLive.js':'9bb53fdbb3b6b60d29532989587e2f11f105578f',
  'lib/klmProgress.js':'811417fb9c9f315ab7e55b4dfe93b50ce428306a',
  'lib/klmShipmentPage.js':'d443ebbc4eccfba7d8efee9ec2b13e5a8ab6da55',
  'lib/lufthansa.js':'2f43bcf0b265f1304bc9ebf1b8ea0daa0cdcf2ec',
  'lib/malaysia.js':'42ce8ceddf8ab40513c9040030051c27daf58715',
  'lib/malaysiaTrackingOne.js':'1955ac29a85c962fa4762b6e1415ea8b10d3ac38',
  'lib/oman.js':'121748e514c484368872d1bf8fd3d0d2865c2852',
  'lib/qatarAirIndiaMovement.js':'31676ae677c5c272e6f047b0ef46a7ab30005387',
  'lib/qatar.js':'574bbd4355313dadeadcfabc313d012054717274',
  'lib/saudiaBrowser.js':'a84676542fdf055e2814f6c118bd66318bb6749d',
  'lib/saudiaCardStep.js':'88b75735526ca1365d2c9060d874d1865968e846',
  'lib/saudiaChina.js':'d867dd3e99b4076403e5a5a4cb660ba741fd8ed5',
  'lib/saudiaConnect.js':'a9211584725a52df41012f381193d7d85d2b6436',
  'lib/saudiaDirectV2.js':'1b4ccfee709b64b90dc1f33c2e65d5fefcdb755b',
  'lib/saudiaDirectV3.js':'f766ccb8d17d963ee85a8ca5971ac75973454669',
  'lib/saudiaDirectV4.js':'e8ccdd7ca50dae2ddd0682e0fb76396b0f569687',
  'lib/saudiaDirectV5.js':'bd0be5c1322cfde5c6faf985130cb4ae6008d5d1',
  'lib/saudiaDirectV6.js':'edbece9c79c0644631c6d9f32dfa6f74d259b9c1',
  'lib/saudiaSal.js':'3e6ee3646ae3b67833d3c379af2b85ffab999fda',
  'lib/saudiaSalV2.js':'21456bfbef2f341ac7205a043554e952acff323c',
  'lib/saudiaScreenshotOcr.js':'230705260b0a0a4c08d8ed1510a2e2204648d7b9',
  'lib/saudiaStepArrow.js':'d9e322d18947f4ec92180616cae5437574ffbe18',
  'lib/saudiaStepMore.js':'eee07f8632a274fb0eac6a2fe2a8f1913c97af30',
  'lib/saudiaTrackingMorePublic.js':'ed02d73c979001cd55b13b318acbe7b6b7679852',
  'lib/thai.js':'d58ec8420281b5ec6561b6fb17b69b265ce73d56',
  'lib/turkish-cookie.js':'5184821d527ea5473263432a96b515d07b20266c',
  'lib/turkish.js':'9e1fc3ade167a684cd241ae4716f591e60d7490f',
  'lib/turkishFreight.js':'9824a0de5f06e8e4339b71de3c4c2fc6da7cf96c',
  'lib/turkishTrackingOne.js':'66ce1cd93f03d35372c1e8faae59359b99f3aba0',
  'lib/vietnam.js':'d0d7a49b0a718174c1d4955d1a3e4fb22e10fd2a',
  'lib/vietnamFreight.js':'f15ce157adb9eedfcba13d003c3aed7c2b258b74',
  'lib/virgin.js':'2a68ae0cb6f7ebd0439a2a766d57de26a274b630',
  // Air Arabia 514: owner-approved temporary lock 2026-11-29; refresh remains active.
  'lib/airArabiaTrackingOne.js':'2217f670e7218a6208de647737eb16e12049de13',
  // Air France 057: owner-approved temporary lock 2026-11-29. Live tracking remains enabled.
  'lib/airFrance.js':'5f45cf5d8a38bb0f42cbfca2b86d554df0a36d82',
  // Owner-approved temporary AF Tracking One adapter unlock, 2026-12-13.

  // Air India (098) official Activity View parser, FOW and movement tracking.
  // Air India temporarily unlocked by owner on 2026-11-29 for tracking-speed optimization.
  // Kuwait (229) working live ETA + IST rollover, verified in Mayavi on 2026-10-13.
  // Freeze only its own parser; shared flight-time helpers remain available to other carriers.
  'lib/kuwait.js':'0b8fd5d3290c5b48b5dcc601de6337ea0e7530c0',
  // Kuwait 229 latest official full-cargo DEP, dated ETA and master merge.
  // Physical 55+32 history remains in the DB; the full-departed view is one row.
  'lib/kuwaitPartLoads.js':'5dc0565ad54c37e5050974ce33fec135ce9b0aa9',
  'lib/kuwaitUnifiedView.js':'4f442d8531668e13681a1488189c382977d28f03',
  'lib/kuwaitFlightEta.js':'34c9d11df7055d5c441f7d75f1f0f9488d6d1148',
  'lib/kuwaitMasterEvents.js':'eb66b2fb73f86b0898263cce756c3e5d58a3406f',
  'lib/kuwaitAircraftDeparture.js':'7cc94d007f8ab31cbb0bf4cd42c6b53c65d756c6',
  // Saudia 065: protected working live SAL chronology, part loads, RCS/ETA
  // timing, scheduled fallback and -6h provisional Mail. Explicit unlock required.
  'lib/saudia.js':'db7739b0860ad49ac762fded8b82654e6c05ff31',
  'lib/saudiaStrong.js':'32ba65e2da6f98beb3ab025b215cd12b4fbaa13b',
  'lib/saudiaDirect.js':'4220f15ef4aaf8e346e98dfd82a7eaa97250a39f',
  'lib/saudiaTransitGuard.js':'9bf92323ab1e36fa6516024a8bdf076183fc4983',
  'lib/saudiaPhysicalParts.js':'c05e8f20d31899f279dea2b1b4fdff179dfddbef',
  'lib/saudiaArrivedMasterFlight.js':'5fd3ac0ebf36d0302a10b2ef68839413ea9cdbf8',
  'lib/saudiaRcfParts.js':'17d5c82b8933676063a0f445d0166cc2707e5d4c',
  'lib/saudiaSalPublic.js':'37413b5d36037483ed963d8599940a4837a97bcc',
  'lib/saudiaFlightDate.js':'5e85ba9841989891dedb1f89125c2739de19dc00',
  'lib/saudiaProvisionalMail.js':'682ca98d12e369604c98dc4eee70530d35789394',
  'lib/saudiaPublishedSchedule.js':'8d735fdb01b288fdaace574da53a4fe85985b72c',
  'lib/saudiaPartEta.js':'fb4b2341cbde569992cdcac392b867ad607ecf80',
  'scripts/checkSaudiaRcsExpected.mjs':'1fd81d6dc839bd7d4473be8a1988d6e710c68ad1',
  // IndiGo is now working on the live V2 deployment; freeze its official adapter,
  // part-load form extraction, sync API and sync component as of 2026-10-11.
  // IndiGo re-locked after manifest, landing and sync repair.
  'lib/indigoBrowser.js':'e6aa5c993e1c7c823adaf1675fd18ff797eddbc4',
  'app/api/indigo-india/route.js':'32c417b51012f84fa3531208373c19f07b3c8615',
  'app/api/indigo-sync/route.js':'18118dda5010a981a634b84ef7c4bae4a99a2afd',
  'app/IndigoAutoSync.js':'ee7f71f3fc5c99e8623cba734b1c259e4e6c0131',
  'lib/ethiopian.js':'66ab51f6cc04336758be8285a47f24441aa1508d',
  'lib/ethiopianReschedule.js':'2c23d4216256e0b0607105ac3236a4bdc935144c',
  'app/api/cron/ethiopian/route.js':'4fc89f8ea0104ab57669620a9916d3775c31235d',
  // CX final-arrival and retention safety remain enforced by functional tests.
  // CX refresh implementation remains protected by its functional contract below.
  // Freeze verified CX 160 flight/ETA retention: partial carrier responses must not blank the dashboard.
  // Owner-requested 2026-11-07 EK reliability follow-up: relock corrected serial-number search and details expansion.
  // Owner-approved temporary Emirates re-lock 2026-12-06; live refresh remains enabled.
  // Owner approved temporary unlock of lib/emirates.js on 2026-12-13 for final-flight consolidation.
  'lib/emiratesFast.js':'7a2224d4e7cc1bb65d51773cac82a73f55c3b197',
  // Thai AirAsia 900 & AirAsia 807 SmartKargo: owner-approved temporary freeze
  // of AWB-specific tracking, DMK connection and verified DEL arrival parser.
  'lib/airAsia.js':'8191d7df6dbb3f71189b1caf311b32ae93d745e8',
  'lib/airAsiaBrowser.js':'aa5639c01c7ccf11d5c25868e19b32c538806ca5',
  'scripts/checkThaiAirAsia900.mjs':'e47c1112054644fa4b7dd379fa6060c22d2c3be0',
});
let changed=false;
for (const [filename,expected] of Object.entries(locked)){
  try{
    const data=readFileSync(filename);
    const head=Buffer.from(`blob ${data.byteLength}\0`);
    const actual=createHash('sha1').update(head).update(data).digest('hex');
    if(actual!==expected){
      console.error(`LOCKED AIRLINE FILE MODIFIED: ${filename}. Explicit unlock approval required.`);
      changed=true;
    }
  }catch(err){console.error(`LOCKED AIRLINE FILE UNREADABLE: ${filename}: ${err.message}`);changed=true;}
}
// Temporary CX lock: preserve protected adapter/cron/policy SHA and the\n// specific CX-only integration gates in the shared multi-airline route.\n// Unlock CX only on explicit instruction from the owner. Other airline\n// changes must remain independently deployable.\n// Cathay relies on a shared track route which also contains other airlines.
 // Avoid freezing the whole shared route; guard only the Cathay integration
 // contract, so KLM/other fixes may still be deployed independently.
const sharedRoute=readFileSync('app/api/track/route.js','utf8');
// Air India 098 and Qatar 157 are locked after the destination and IST fixes. The dedicated
// parser is SHA-protected above; guard only its shared-route integration here
// so other airline fixes and global refresh cadence remain editable.
const airIndiaRouteContract=[
  ['Air India adapter import',"import { trackAirIndia } from '../../../lib/airIndia.js';"],
  ['Air India dedicated 098 routing',"if(mawb.startsWith('098-')) return trackAirIndia(mawb);"],
  ['Air India official adapter fast path',"const airIndiaFastPath=mawb.startsWith('098-');"],
  ['Air India generic API bypass','skipGenericApi=ethiopianFastPath||klmFastPath||flydubaiFastPath||airArabiaOfficialOnly||airIndiaFastPath'],
  ['Air India Activity View split-load data priority','if(airIndiaFastPath&&direct){']
];
for(const [label,fragment] of airIndiaRouteContract){
  if(!sharedRoute.includes(fragment)){
    console.error('AIR INDIA SAFETY CONTRACT CHANGED: '+label+'. Explicit unlock approval required.');
    changed=true;
  }
}
// Saudia shared multi-airline integrations are protected by narrow functional
// contracts: other carriers and unrelated features may still be edited.
const saudiaRouteLock=[
  ['SAL strong chronology source','trackSaudiaDirect(mawb)'],
  ['Saudia verified final-arrival evidence','shipment=enforceSaudiaArrivalEvidence(shipment);'],
  ['Saudia independent physical part chronology','shipment=resolveSaudiaArrivedMasterFlight(reconcileSaudiaPhysicalParts(shipment));']
];
for(const [label,fragment] of saudiaRouteLock){
  if(!sharedRoute.includes(fragment)){
    console.error('LOCKED SAUDIA TRACKING CONTRACT MODIFIED: '+label+'. Explicit owner-approved unlock required.');
    changed=true;
  }
}
const saudiaDashboardSource=readFileSync('app/DashboardClient.js','utf8');
const saudiaDashboardLock=[
  ['Saudia provisional Mail calculation',"mailTimeFrom(mailArrivalDate,arrivalTime)||saudiaRcsProvisionalMailTime(merged)"],
  ['Saudia RCS live schedule and time display','saudiaRcsScheduledTime(r)'],
  ['Saudia provisional Mail calculation for rows','const saudiaPlanningMail=saudiaRcsProvisionalMailTime(row);'],
  ['Saudia provisional Mail visible label','{saudiaRcsProvisionalMailTime(r)&&'],
  ['Saudia RCS Mail provisional warning','PROVISIONAL •'],
  ['Saudia no false cargo RCS overdue blink',"if(event==='FOW'||!(movement==='DEPARTED'"],
];
for(const [label,fragment] of saudiaDashboardLock){
  if(!saudiaDashboardSource.includes(fragment)){
    console.error('LOCKED SAUDIA DISPLAY/MAIL CONTRACT MODIFIED: '+label+'. Explicit owner-approved unlock required.');
    changed=true;
  }
}
const saudiaCronSource=readFileSync('app/api/cron/refresh/route.js','utf8');
for(const [label,fragment] of [
  ['Saudia provisional Mail helper',"import { saudiaRcsProvisionalMailTime } from '../../../../lib/saudiaProvisionalMail.js';"],
  ['Saudia background provisional Mail',"saudiaRcsProvisionalMailTime({...combined,status})"],
  ['Saudia background cargo-arrival guard','incoming=enforceSaudiaArrivalEvidence({...existing,...incoming});']
]){
  if(!saudiaCronSource.includes(fragment)){
    console.error('LOCKED SAUDIA BACKGROUND REFRESH CONTRACT MODIFIED: '+label+'. Explicit unlock required.');
    changed=true;
  }
}
const saudiaPackage=JSON.parse(readFileSync('package.json','utf8'));
for(const script of ['checkSaudiaRcsExpected.mjs','checkImportArrivalMail.mjs','checkLockedAirlines.mjs']){
  if(!String(saudiaPackage.scripts?.prebuild||'').includes('node scripts/'+script)){
    console.error('LOCKED SAUDIA VERIFICATION DISABLED: '+script+'. Explicit owner-approved unlock required.');
    changed=true;
  }
}
// Kuwait live-lock: preserve its integrations without
// freezing shared files which other airlines legitimately need to edit.
// Every deploy checks these gates AND immutable carrier-specific Git blob SHAs.
const userLockedRoute=[
  ['Kuwait official full-master DEP/RCF parser',
    'Object.assign(direct,reconcileKuwaitMasterEvents(direct,directResult?.debug?.ops||[]));'],
  ['Kuwait same-flight split reconciliation',
    'const split=kuwaitPartLoadFromActivity(directResult?.debug?.ops||[],direct);'],
  ['Kuwait dated flight ETA no cargo DEP+7h',
    'Object.assign(direct,applyKuwaitDatedEta(direct,'],
  ['Kuwait per-flight ETA source',
    'kuwaitDatedArrivalEta(direct,flightEtaSource||{})'],
  ['Kuwait independent full-master part history',
    'shipment.partShipments=direct.partShipments;']
];
for(const [label,fragment] of userLockedRoute){
  if(!sharedRoute.includes(fragment)){
    console.error('LOCKED SAUDIA/KUWAIT LIVE INTEGRATION CHANGED: '+label+'. Explicit user-approved unlock required.');
    changed=true;
  }
}
const kuwaitDashboard=readFileSync('app/DashboardClient.js','utf8');
for(const [label,fragment] of [
  ['Full Kuwait DEP master consolidation','const one=consolidatedKuwaitDeparture(row);'],
  ['Kuwait 229 full-load Mail operation',"operation:unified?'kuwaitMasterMail':undefined"],
  ['Kuwait 229 full-load Customs operation',"operation:'kuwaitMasterCustoms',customsCleared:cleared"]
]){
  if(!kuwaitDashboard.includes(fragment)){
    console.error('LOCKED SAUDIA/KUWAIT LIVE DASHBOARD CHANGED: '+label+'. Explicit user-approved unlock required.');
    changed=true;
  }
}
const kuwaitSaveRoute=readFileSync('app/api/shipments/route.js','utf8');
for(const [label,fragment] of [
  ['Kuwait atomic full-master Mail flag',"const kuwaitBulkMail=body?.operation==='kuwaitMasterMail';"],
  ['Kuwait atomic full-master Customs flag',"const kuwaitBulkCustoms=body?.operation==='kuwaitMasterCustoms';"],
  ['Kuwait full master validated before bulk update','if(!consolidatedKuwaitDeparture(updated)){']
]){
  if(!kuwaitSaveRoute.includes(fragment)){
    console.error('LOCKED KUWAIT SHARED SAVE CHANGED: '+label+'. Explicit user-approved unlock required.');
    changed=true;
  }
}

const cathayRouteContract=[
  ["Cathay official adapter import","import { trackCathay } from '../../../lib/cathay.js';"],
  ["Cathay dedicated 160 tracking","if(mawb.startsWith('160-')) return trackCathay(mawb,{fastTerminal:options?.fastTerminal===true});"],
  ["Cathay prefix fast path","const cathayFastPath=mawb.startsWith('160-');"],
  ["Cathay shared persistence","airIndiaFastPath||qatarFastPath||cathayFastPath||malaysiaFastPath"],
  ["Cathay saved-row eligibility","mawb.startsWith('074-')||mawb.startsWith('160-')||mawb.startsWith('098-')"],
  ["Cathay verified flight/ETA retained before API response","shipment=preserveCathayFlight(previousCx,shipment,mawb);"],
  ["CX current official response must pass final-arrival status guard","shipment=guardCathayFinalArrival(shipment);"],
  ["Cathay verified flight/ETA retained during DB save","tracked=preserveCathayFlight(existingCx?.[0]?.data||{},tracked,mawb);"],
  ["Cathay final-arrival status guarded before DB persistence","tracked=guardCathayFinalArrival(tracked);"],
  ["CX incomplete official-result fallback","if(cathayFastPath&&(!directResult?.ok||cathayIncomplete)){"],
  ["CX empty official shell guard","if(cathayFastPath&&directResult?.ok){"],
  ["CX preserves previous data on temporary upstream blank","cathay_empty_response_rejected"],
  ["CX original confirmed-allotment departure preserved","const preserveCxSchedule=cathayFastPath&&Boolean(direct?.departureTime&&direct?.departureDate)&&dep.departureIsActual!==true;"],
  ["CX HKG departure timezone preserved","if(cathayFastPath&&direct?.departureTimeZone&&"],
  ["CX IST departure timezone restored","shipment.departureTimeZone=direct.departureTimeZone;"],
  ["CX arrival timezone preserved","if(cathayFastPath&&direct?.arrivalTimeZone&&"],
  ["CX IST arrival timezone restored","shipment.arrivalTimeZone=direct.arrivalTimeZone;"],
  ["CX stale error clears after verified tracking","if(mawb.startsWith('160-')&&(key==='trackingError'||key==='manualHint')&&value==='')continue;"]
];
for(const [label,fragment] of cathayRouteContract){
  if(!sharedRoute.includes(fragment)){
    console.error('LOCKED CATHAY INTEGRATION CHANGED: '+label+'. Explicit unlock approval required.');
    changed=true;
  }
}
// The verified Cathay details must survive dashboard/browser saves as well as
// the main /api/track response. These are shared modules, so enforce only the
// CX-specific contracts instead of locking all airline dashboards or endpoints.
const cxShipmentsRoute=readFileSync('app/api/shipments/route.js','utf8');
if(!cxShipmentsRoute.includes("if(incomingAwb.startsWith('160-'))rowForSave=guardCathayFinalArrival(rowForSave);")){
  console.error('TEMPORARILY LOCKED CATHAY STATUS SAVE CHANGED: Future arrival cannot be shown as ARRIVED.');
  changed=true;
}
if(!cxShipmentsRoute.includes("rowForSave=preserveCathayFlight(existingRow?.data||{},rowForSave,incomingAwb);")){
  console.error('LOCKED CATHAY SHARED SAVE CONTRACT CHANGED: CX 160 must retain saved flight and arrival.');
  changed=true;
}
const savedCx={mawb:'160-18873536',flightNo:'CX679',origin:'HKG',
  destination:'DEL',arrivalDate:'2026-10-18',arrivalTime:'23:50',
  arrivalIsActual:false,arrivalEstimate:true,status:'BOOKED'};
const incomplete=preserveCathayFlight(savedCx,{mawb:savedCx.mawb,
  flightNo:'',arrivalDate:'',arrivalTime:'',status:'TRACKING'},savedCx.mawb);
if(incomplete.flightNo!=='CX679'||incomplete.arrivalDate!=='2026-10-18'||
   incomplete.arrivalTime!=='23:50'||incomplete.status!=='BOOKED'){
  console.error('LOCKED CATHAY RETENTION REGRESSION: Partial carrier response erased verified flight or arrival.');
  changed=true;
}
const newerCx=preserveCathayFlight(savedCx,{mawb:savedCx.mawb,flightNo:'CX677',
  arrivalDate:'',arrivalTime:''},savedCx.mawb);
if(newerCx.flightNo!=='CX677'||newerCx.arrivalTime){
  console.error('LOCKED CATHAY NEW-FLIGHT REGRESSION: Stale CX679 ETA was attached to CX677.');
  changed=true;
}
const updatedCx=preserveCathayFlight(savedCx,{mawb:savedCx.mawb,flightNo:'CX679',
  arrivalDate:'2026-10-19',arrivalTime:'01:15'},savedCx.mawb);
if(updatedCx.arrivalDate!=='2026-10-19'||updatedCx.arrivalTime!=='01:15'){
  console.error('LOCKED CATHAY NEW-ARRIVAL REGRESSION: New verified ETA did not replace old ETA.');
  changed=true;
}
const qatarSame=preserveCathayFlight(savedCx,{mawb:'157-53523153',
  flightNo:'',arrivalTime:''},'157-53523153');
if(qatarSame.flightNo||qatarSame.arrivalTime){
  console.error('LOCKED CATHAY CROSS-CARRIER REGRESSION: Other airline was modified.');
  changed=true;
}
// Kuwait (229) uses a dedicated official reader with dated arrival fallback.
 // Protect the working shared-route wiring and save-to-existing-row contract
 // without freezing the rest of the shared multi-airline tracking route.
const kuwaitRouteContract=[
  ["Kuwait official adapter import","import { trackKuwait } from '../../../lib/kuwait.js';"],
  ["Kuwait 229 official adapter routing","if(mawb.startsWith('229-')) return trackKuwait(mawb);"],
  ["Kuwait generic browser adapter bypass","if(mawb.startsWith('229-')) return {ok:false,skipped:true,reason:'KUWAIT AIRWAYS USES DEDICATED DETAILS TABLE ADAPTER'};"],
  ["Kuwait 229 fast path","const kuwaitFastPath=mawb.startsWith('229-');"],
  ["Kuwait prefers dedicated tracker over generic API","||thaiFastPath||kuwaitFastPath||malaysiaFastPath"],
  ["Kuwait dedicated adapter source preference","kuwaitFastPath?'KUWAIT AIRWAYS DEDICATED DETAILS TABLE ADAPTER IS PRIMARY'"],
  ["Kuwait bypasses generic OCR","||mawb.startsWith('229-')||"],
  ["Kuwait prefix eligible for DB persistence","||mawb.startsWith('807-')||mawb.startsWith('229-')"],
  ["Kuwait live update persists in existing MAWB row","||kuwaitFastPath||mawb.startsWith('607-')"]
];
for(const [label,fragment] of kuwaitRouteContract){
  if(!sharedRoute.includes(fragment)){
    console.error('LOCKED KUWAIT INTEGRATION CHANGED: '+label+'. Explicit unlock approval required.');
    changed=true;
  }
}
// Keep the existing IndiGo 312 routing and part-load reconciliation wired up.
// Other airline logic in the shared track route is intentionally not locked.
const indigoRouteContract=[
  ['IndiGo official adapter import',"import { trackIndigo } from '../../../lib/indigo.js';"],
  ['IndiGo dedicated 312 tracking',"if(mawb.startsWith('312-')) return trackIndigo(mawb);"],
  ['IndiGo fast path',"const indigoFastPath=mawb.startsWith('312-');"],
  ['IndiGo part-load logic',"if(indigoFastPath&&Array.isArray(shipment.partShipments)&&shipment.partShipments.length){"],
  ['IndiGo master quantity prevents false split','shipment.partLoad=masterPiecesCount>0'],
  ['IndiGo full offload status survives','(lastIdentifiedMovement?.status||refreshedParts[0]?.status||shipment.status);'],
  ['IndiGo persisted tracking',"||indigoFastPath||klmFastPath||ethiopianFastPath"],
  ['IndiGo dedicated browser handling',"if(mawb.startsWith('312-')) return {ok:false,skipped:true,reason:'INDIGO USES DEDICATED SMARTKARGO FORM ADAPTER'};"],
];
for(const [label,fragment] of indigoRouteContract){
  if(!sharedRoute.includes(fragment)){
    console.error('LOCKED INDIGO INTEGRATION CHANGED: '+label+'. Explicit unlock approval required.');
    changed=true;
  }
}
// Ethiopian 071 is locked without freezing the shared multi-airline route.
// These invariants block accidental removal of official tracking, estimated
// final-flight ETA, no-OCR policy and server persistence on later KLM updates.
const ethiopianRouteContract=[
  ["Ethiopian official adapter import","import { trackEthiopian } from '../../../lib/ethiopian.js';"],
  ["Ethiopian dedicated 071 tracking","if(mawb.startsWith('071-')) return trackEthiopian(mawb);"],
  ["Ethiopian fast path","const ethiopianFastPath=mawb.startsWith('071-');"],
  ["Ethiopian official-only source","const skipGenericApi=ethiopianFastPath||klmFastPath||"],
  ["Ethiopian skip OCR","const skipGenericOcr=mawb.startsWith('071-')||mawb.startsWith('074-')"],
  ["Ethiopian AWB live verification","const hasUseful=ethiopianFastPath"],
  ["Ethiopian saved row eligibility","mawb.startsWith('071-')||mawb.startsWith('074-')||"],
  ["Ethiopian persistence","||klmFastPath||ethiopianFastPath||virginFastPath"]
];
for(const [label,fragment] of ethiopianRouteContract){
  if(!sharedRoute.includes(fragment)){
    console.error('LOCKED ETHIOPIAN INTEGRATION CHANGED: '+label+'. Explicit unlock approval required.');
    changed=true;
  }
}
// Protect only Ethiopian's live-data preference on the shared dashboard.
// The rest of the dashboard can evolve, including Remarks column styling.
const dashboard=readFileSync('app/DashboardClient.js','utf8');
// Under one genuine Saudia split-load MAWB, a manifested first part still
// requires a balance row before any piece has reached the destination.
if(!dashboard.includes('if(masterTotal>0&&parts.length>0&&available>0){')){
  console.error('SAUDIA PENDING BALANCE REGRESSION: 17/67 MAN must show 50/67 pending even before any destination arrival.');
  changed=true;
}
// The Active Sheet weight must count all visible physical parts, including
// future manifests, without requiring ARRIVED/Customs Clear status.
// Otherwise pending SV manifests silently disappear from the total.
for(const [label,fragment] of [
  ['all physical parts counted',"if(row._partKey)return partKg(row.weight)||0;"],
  ['single partial rows counted',"return fractional?(partKg(row.weight)||0):weightForTotal(row);"],
  ['one master or sum of physical parts and its unmanifested Saudia balance',"if(parts.length)total+=group.filter(p=>p._partKey||p._saudiaPendingVirtual===true).reduce((sum,p)=>sum+summaryRowWeight(p,activeTab),0);"],
  ['Saudia outstanding physical kg included once',"if(row._saudiaPendingVirtual===true)return partKg(row.weight)||0;"]
]){
  if(!dashboard.includes(fragment)){
    console.error('LOCKED ACTIVE WEIGHT REGRESSION: '+label);
    changed=true;
  }
}

// Backend scheduled tracking continues when no employee/admin has Mayavi open.
const saudiaCronConfig=JSON.parse(readFileSync('vercel.json','utf8'));
if(!Array.isArray(saudiaCronConfig.crons)||!saudiaCronConfig.crons.some(c=>c.path==='/api/cron/refresh'&&c.schedule==='0 */2 * * *')){
  console.error('LOCKED MAYAVI AIR CARGO 2-HOUR SERVER REFRESH CHANGED.');
  changed=true;
}
const ethiopianDashboardContract=[
  ['Ethiopian database priority at startup',"const serverAuthoritative=key.startsWith('071')||"],
  ['Ethiopian database priority while polling',"out.push(key.startsWith('071')||"]
];
for(const [label,fragment] of ethiopianDashboardContract){
  if(!dashboard.includes(fragment)){
    console.error('LOCKED ETHIOPIAN DASHBOARD FLOW CHANGED: '+label+'. Explicit unlock approval required.');
    changed=true;
  }
}
// Cathay 160: shared Neon data is authoritative, not a newer stale local
// browser row which can be blank after a partially hydrated CX refresh.
const cathayDashboardContract=[
  ['CX startup DB hydration',"const serverAuthoritative=key.startsWith('071')||key.startsWith('098')||key.startsWith('160')"],
  ['CX final destination status protection',"Object.assign(merged,guardCathayFinalArrival(merged));"],
  ['CX one-minute server sync',"out.push(key.startsWith('071')||key.startsWith('098')||key.startsWith('160')"]
];
for(const [label,fragment] of cathayDashboardContract){
  if(!dashboard.includes(fragment)){
    console.error('LOCKED CATHAY DISPLAY CONTRACT CHANGED: '+label+'. Explicit unlock approval required.');
    changed=true;
  }
}
// Cathay 160 automatic refresh remains every five minutes, even with the app closed.
const cathayCronConfig=JSON.parse(readFileSync('vercel.json','utf8'));
if(!Array.isArray(cathayCronConfig.crons)||!cathayCronConfig.crons.some(item=>
  item.path==='/api/cron/cathay'&&item.schedule==='*/5 * * * *')){
  console.error('TEMPORARILY LOCKED CATHAY 5-MINUTE BACKGROUND REFRESH CHANGED.');
  changed=true;
}
// The live ET cron must continue independently of other airlines; only the
// ET-specific cadence is guarded (other schedules may be changed normally).
const config=JSON.parse(readFileSync('vercel.json','utf8'));
if(!Array.isArray(config.crons)||!config.crons.some(item=>
  item.path==='/api/cron/ethiopian'&&item.schedule==='*/30 * * * *')){
  console.error('LOCKED ETHIOPIAN AUTO REFRESH CHANGED: Explicit unlock approval required.');
  changed=true;
}
// Thai AirAsia 900 temporary lock: shareable multi-airline API and dashboard
// remain editable for other carriers, but the final-station arrival rules,
// scheduled flight label and 807/900 regression checks must remain in place.
// Only the owner may explicitly unlock the 900 checks for future amendments.
const airAsiaTrackSource=readFileSync('app/api/track/route.js','utf8');
const airAsiaDisplaySource=readFileSync('app/DashboardClient.js','utf8');
const airAsiaPkg=JSON.parse(readFileSync('package.json','utf8'));
for(const [name,source,expected] of [
  ['SmartKargo official 900/807 reader',airAsiaTrackSource,"const official=await trackAirAsia(mawb);"],
  ['Thai AirAsia final-delhi actual guard',airAsiaTrackSource,"if(mawb.startsWith('900-')&&shipment.arrivalIsActual!==true)"],
  ['Thai AirAsia stale arrival clears',airAsiaTrackSource,"shipment.arrivalVerifiedAbsent=true;"],
  ['Thai AirAsia scheduled arrival retained separately',airAsiaTrackSource,"shipment.scheduledArrivalDate=converted.arrivalDate;"],
  ['900 final-flight scheduled UI helper',airAsiaDisplaySource,'function airAsiaScheduledFinalArrival(row={})'],
  ['900 no false final arrival',airAsiaDisplaySource,'row.arrivalIsActual===true||row.arrivalVerifiedAbsent!==true'],
  ['900 must require DEL destination',airAsiaDisplaySource,"destination!=='DEL'"],
  ['900 UI shows scheduled date',airAsiaDisplaySource,'r.arrivalDate||airAsiaScheduledFinalArrival(r)?.date'],
  ['900 UI labels destination pending',airAsiaDisplaySource,'SCHEDULED ONLY • DEL NOT ARRIVED'],
  ['900 UI shows IST expected time',airAsiaDisplaySource,'IST • EXPECTED ONLY'],
  ['900 script executes on every build',String(airAsiaPkg.scripts?.prebuild||''),'node scripts/checkThaiAirAsia900.mjs']
]){
  if(!source.includes(expected)){
    console.error('LOCKED THAI AIRASIA 900 REGRESSION: '+name+'. Owner approval required to unlock.');
    changed=true;
  }
}

// Air France (057): freeze carrier adapters, plus its narrow shared wiring.
// Live tracking and refresh remain active; unlock only on owner instruction.
for(const [label,source,fragment] of [
  ["AF dedicated adapter",sharedRoute,"if(mawb.startsWith('057-')) return trackAirFrance(mawb);"],
  ["AF live AWB verification",sharedRoute,"if(!direct?.ok||shipment?.mawb!==mawb||!shipment.airFranceLiveVerifiedAt||!concrete(shipment))"],
  ["AF final leg persistence",sharedRoute,"if(mawb.startsWith('057')&&tracked.airFranceLiveVerifiedAt&&tracked.airFranceFinalLegVerified){"],
  ["AF final departure fields",sharedRoute,"for(const key of ['finalDepartureOrigin','finalDepartureDestination','finalDepartureIsActual','finalDepartureDate','finalDepartureTime','finalDepartureTimeZone'])if(Object.hasOwn(tracked,key))patch[key]=tracked[key];"],
  ["AF final destination ETA",sharedRoute,"patch.arrivalDate=tracked.scheduledArrivalDate;patch.arrivalTime=tracked.scheduledArrivalTime;"],
  ["AF transit status",dashboard,"if(n.startsWith('057-')&&(s==='IN TRANSIT'||(via&&s==='DEPARTED'&&row.finalDepartureIsActual!==true)))return'IN TRANSIT';"],
  ["AF ETA display",dashboard,"if(rowMawb.startsWith('057-')&&merged.airFranceLiveVerifiedAt&&merged.arrivalIsActual!==true&&merged.scheduledArrivalDate&&merged.scheduledArrivalTime){"],
  ["AF ETA fields",dashboard,"merged.arrivalDate=merged.scheduledArrivalDate;merged.arrivalTime=merged.scheduledArrivalTime;"],
  ["AF startup database priority",dashboard,"key.startsWith('141')||key.startsWith('065')||key.startsWith('057');if(!serverAuthoritative"],
  ["AF live database polling",dashboard,"key.startsWith('141')||key.startsWith('065')||key.startsWith('057')||st>=lt?sr:lr"],
  ["AF stale browser save guard",kuwaitSaveRoute,"WHEN LEFT(EXCLUDED.awb,3)='057'"],
  ["AF verified server snapshot priority",kuwaitSaveRoute,"AND COALESCE(EXCLUDED.data->>'airFranceLiveVerifiedAt','')<=COALESCE(mayavi_shipments.data->>'airFranceLiveVerifiedAt','')"],
]){
  if(!source.includes(fragment)){
    console.error('TEMPORARILY LOCKED AIR FRANCE 057 REGRESSION: '+label+'. Explicit owner-approved unlock required.');
    changed=true;
  }
}

// Air Arabia 514: protect the verified live adapter wiring without freezing shared routes.
for(const [label,fragment] of [
  [
    "G9 live adapter import",
    "import { trackAirArabiaGuest } from '../../../lib/airArabiaTrackingOne.js';"
  ],
  [
    "G9 live request",
    "const live=official?{ok:true,shipment:official}:officialOnly?null:await trackAirArabiaGuest(mawb);"
  ],
  [
    "G9 AWB verification",
    "if(live?.ok&&live.shipment?.mawb===mawb&&live.shipment.airArabiaLiveVerifiedAt&&concrete(live.shipment)){"
  ],
  [
    "G9 database preservation",
    "shipment=preserveAirArabiaArrival(current.data,fresh);"
  ],
  [
    "G9 verified response",
    "provider:shipment.source,shipment,serverSaved,liveTracking:true"
  ]
]){
  if(!sharedRoute.includes(fragment)){
    console.error('TEMPORARILY LOCKED AIR ARABIA 514 REGRESSION: '+label+'. Explicit owner-approved unlock required.');
    changed=true;
  }
}
// Emirates-only shared route guards; other airlines remain editable.
for(const fragment of ["if(mawb.startsWith('176-')) return trackEmirates(mawb);","shipment.loadStatus==='Complete Load in transit'&&shipment.partLoad===false&&shipment.isPartLoad===false","patch.emiratesHistoricalParts=oldParts.length?oldParts:(stored.emiratesHistoricalParts||[]);","arrivalDate:shipment.arrivalDate||'',arrivalTime:shipment.arrivalTime||''"]){
  if(!sharedRoute.includes(fragment)){
    console.error('LOCKED EMIRATES 176 CONTRACT CHANGED: '+fragment+'. Explicit owner-approved unlock required.');
    changed=true;
  }
}
if(changed)process.exit(1);
console.log('Airline lock check passed: Saudia (065) live SAL, dated SV flight schedule, RCS planned arrival, -6h provisional Mail and physical parts are SOURCE-CODE SHA-LOCKED; shared Saudia dashboard, route and cron contracts protected. Kuwait (229), Cathay (160), Emirates (176), IndiGo (312; adapter and movement lookup locked), Ethiopian (071), Thai AirAsia (900), Air France (057), and Air Arabia (514) locks remain active. Live tracking and refresh remain enabled.');
