export const AIRLINES = {
  '001': { name: 'American Airlines Cargo', iata: 'AA', region: 'USA', url: 'https://www.aacargo.com/AACargo/tracking' },
  '006': { name: 'Delta Cargo', iata: 'DL', region: 'USA', url: 'https://www.deltacargo.com/Cargo/trackShipment' },
  '014': { name: 'Air Canada Cargo', iata: 'AC', region: 'Canada', url: 'https://www.aircanada.com/cargo/tracking?lang=en' },
  '016': { name: 'United Cargo', iata: 'UA', region: 'USA', url: 'https://www.unitedcargo.com/en/us/track' },
  '020': { name: 'Lufthansa Cargo', iata: 'LH', region: 'Germany', url: 'https://www.lufthansa-cargo.com/en/eservices/etracking', priority: true },
  '023': { name: 'FedEx Express', iata: 'FX', region: 'USA', url: 'https://www.fedex.com/en-us/tracking.html' },
  '057': { name: 'Air France KLM Martinair Cargo', iata: 'AF', region: 'Europe', url: 'https://www.afklcargo.com/', priority: true },
  '065': { name: 'Saudia Cargo', iata: 'SV', region: 'Saudi Arabia / Jeddah', url: 'https://saudiacargo.com/en/digital-services', priority: true },
  '071': { name: 'Ethiopian Cargo', iata: 'ET', region: 'Ethiopia / Africa', url: 'https://cargo.ethiopianairlines.com/my-cargo/track-your-shipment', priority: true },
  '072': { name: 'Gulf Air Cargo', iata: 'GF', region: 'Bahrain', url: 'https://parcelsapp.com/en/carriers/gulf-air-cargo', priority: true },
  '074': { name: 'KLM Cargo', iata: 'KL', region: 'Europe', url: 'https://www.afklcargo.com/' },
  '075': { name: 'Iberia Cargo / IAG Cargo', iata: 'IB', region: 'Europe / UK network', url: 'https://www.iagcargo.com/' },
  '098': { name: 'Air India Cargo', iata: 'AI', region: 'India', url: 'https://aicargoportal.airindia.com/icargoneoportal/app/main/#/app', priority: true },
  '112': { name: 'China Cargo Airlines', iata: 'CK', region: 'China / Asia', url: 'https://www.ckair.com/' },
  '125': { name: 'British Airways / IAG Cargo', iata: 'BA', region: 'UK', url: 'https://www.iagcargo.com/' },
  '126': { name: 'Garuda Indonesia Cargo', iata: 'GA', region: 'Indonesia / Asia', url: 'https://www.garuda-indonesia.com/' },
  '131': { name: 'Japan Airlines Cargo', iata: 'JL', region: 'Japan / Asia', url: 'https://www.jal.co.jp/jp/en/jalcargo/' },
  '141': { name: 'flydubai Cargo', iata: 'FZ', region: 'Dubai / UAE', url: 'https://www.flydubai.com/en/information/cargo/', priority: true },
  '157': { name: 'Qatar Airways Cargo', iata: 'QR', region: 'Qatar', url: 'https://www.qrcargo.com/s/track-your-shipment', priority: true },
  '160': { name: 'Cathay Cargo', iata: 'CX', region: 'Hong Kong / Asia', url: 'https://www.cathaycargo.com/en-us/track-and-trace.html', priority: true },
  '172': { name: 'Cargolux', iata: 'CV', region: 'Europe', url: 'https://www.cargolux.com/track-and-trace' },
  '176': { name: 'Emirates SkyCargo', iata: 'EK', region: 'Dubai / UAE', url: 'https://eskycargo.emirates.com/app/offerandorder/#/home/find-offer', priority: true },
  '180': { name: 'Korean Air Cargo', iata: 'KE', region: 'Korea / Asia', url: 'https://cargo.koreanair.com/en/tracking' },
  '205': { name: 'ANA Cargo', iata: 'NH', region: 'Japan / Asia', url: 'https://www.anacargo.jp/en/int/' },
  '217': { name: 'THAI Cargo', iata: 'TG', region: 'Bangkok / Thailand', url: 'https://www.thaicargo.com/en/tracking', priority: true },
  '229': { name: 'Kuwait Airways Cargo', iata: 'KU', region: 'Kuwait', url: 'https://www.kuwaitairways.com/en/cargo/tracking', priority: true },
  '232': { name: 'Malaysia Airlines Cargo', iata: 'MH', region: 'Malaysia', url: 'https://www.maskargo.com/', priority: true },
  '235': { name: 'Turkish Cargo', iata: 'TK', region: 'Türkiye / Europe', url: 'https://turkishcargo.com/en/cargo-tracking', priority: true },
  '297': { name: 'China Airlines Cargo', iata: 'CI', region: 'Taiwan', url: 'https://cargo.china-airlines.com/ccnetv2/content/manage/ShipmentTracking.aspx' },
  '312': { name: 'IndiGo CarGo', iata: '6E', region: 'India', url: 'https://6ecargo.goindigo.in/FrmAWBTracking.aspx', priority: true },
  '369': { name: 'Atlas Air Cargo', iata: '5Y', region: 'USA', url: 'https://www.atlasair.com/cargo-services/track-and-trace/' },
  '406': { name: 'UPS Airlines', iata: '5X', region: 'USA', url: 'https://www.ups.com/track' },
  '514': { name: 'Air Arabia Cargo', iata: 'G9', region: 'Sharjah / UAE', url: 'https://airarabia-g9.ibsplc.aero/icargoneoportal/app/main/#/app', priority: true },
  '603': { name: 'SriLankan Cargo', iata: 'UL', region: 'Sri Lanka / Asia', url: 'https://www.srilankancargo.com/', priority: true },
  '607': { name: 'Etihad Cargo', iata: 'EY', region: 'Abu Dhabi / UAE', url: 'https://www.etihadcargo.com/en/e-services/shipment-tracking', priority: true },
  '618': { name: 'Singapore Airlines Cargo', iata: 'SQ', region: 'Singapore', url: 'https://www.siacargo.com/' },
  '695': { name: 'EVA Air Cargo', iata: 'BR', region: 'Taiwan', url: 'https://www.brcargo.com/' },
  '738': { name: 'Vietnam Airlines Cargo', iata: 'VN', region: 'Vietnam', url: 'https://track.champ.aero/vn', priority: true },
  '775': { name: 'SpiceJet Cargo', iata: 'SG', region: 'India', url: 'https://corporate.spicejet.com/Cargo.aspx' },
  '781': { name: 'China Eastern Cargo', iata: 'MU', region: 'China', url: 'https://cargo.ceair.com/' },
  '784': { name: 'China Southern Cargo', iata: 'CZ', region: 'China', url: 'https://cargo.csair.com/pages/cargotracking' },
  '807': { name: 'AirAsia Cargo / Teleport', iata: 'AK', region: 'Malaysia / Southeast Asia', url: 'https://airasia.smartkargo.com/FrmAWBTracking.aspx', priority: true },
  '900': { name: 'Thai AirAsia Cargo / Teleport', iata: 'FD', region: 'Thailand / Southeast Asia', url: 'https://airasia.smartkargo.com/FrmAWBTracking.aspx', priority: true },
  '816': { name: 'Batik Air Malaysia', iata: 'OD', region: 'Malaysia', url: 'https://www.batikair.com/', priority: true },
  '910': { name: 'Oman Air Cargo', iata: 'WY', region: 'Oman', url: 'https://cargo.omanair.com/track-shipment', priority: true },
  '932': { name: 'Virgin Atlantic Cargo', iata: 'VS', region: 'UK', url: 'https://www.virginatlanticcargo.com/' },
  '933': { name: 'Nippon Cargo Airlines', iata: 'KZ', region: 'Japan', url: 'https://www.nca.aero/e/service/tracing/' },
  '978': { name: 'VietJet Cargo', iata: 'VJ', region: 'Vietnam', url: 'https://www.vietjetair.com/' },
  '999': { name: 'Air China Cargo', iata: 'CA', region: 'China', url: 'https://www.airchinacargo.com/' }
};

export const CONFIGURED_PREFIXES = Object.keys(AIRLINES);
export const PRIORITY_PREFIXES = Object.entries(AIRLINES).filter(([,v])=>v.priority).map(([k])=>k);

export function normalizeMawb(value='') {
  const digits = String(value).replace(/\D/g,'');
  return digits.length === 11 ? `${digits.slice(0,3)}-${digits.slice(3)}` : '';
}
export function airlineForMawb(mawb='') {
  return AIRLINES[String(mawb).replace(/\D/g,'').slice(0,3)] || null;
}
