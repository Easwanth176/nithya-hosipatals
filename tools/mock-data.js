require("./env");
const db = require("../lib/db");
const auth = require("../lib/auth");
const { admissionBill } = require("../lib/billing");

const KEY = "mock_data";
const DAYS = 30;
const FEE = 300;

let seed = 20261127;
function rand() {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const int = (min, max) => min + Math.floor(rand() * (max - min + 1));
const pick = (list) => list[Math.floor(rand() * list.length)];
const chance = (p) => rand() < p;
function weighted(pairs) {
  let r = rand() * pairs.reduce((s, [, w]) => s + w, 0);
  for (const [value, w] of pairs) if ((r -= w) < 0) return value;
  return pairs[pairs.length - 1][0];
}

const istDay = (date = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(date);
function addDays(day, n) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const pad = (n) => String(n).padStart(2, "0");
const at = (day, minutes) => `${day}T${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}:00+05:30`;
const addMinutes = (iso, n) => new Date(new Date(iso).getTime() + n * 60000).toISOString();
const isSunday = (day) => new Date(`${day}T00:00:00Z`).getUTCDay() === 0;

const FEMALE = ["Lakshmi", "Padmavathi", "Sravani", "Swathi", "Bhavani", "Durga Devi", "Ramya", "Sirisha", "Keerthi", "Mounika",
  "Anusha", "Divya", "Haritha", "Jyothi", "Kavya", "Madhavi", "Naga Lakshmi", "Pavani", "Prasanna", "Radha", "Rajeswari",
  "Revathi", "Sai Priya", "Sandhya", "Sowjanya", "Sujatha", "Tejaswi", "Vani", "Vijaya Lakshmi", "Yamini", "Lavanya", "Sunitha",
  "Usha Rani", "Hema Latha", "Bhargavi", "Aruna", "Sailaja", "Kalyani", "Manasa", "Niharika", "Gayathri", "Supriya", "Rama Devi",
  "Venkata Lakshmi", "Satyavathi", "Annapurna", "Hymavathi", "Siva Parvathi"];
const MALE = ["Ravi Kumar", "Srinivasa Rao", "Naresh", "Suresh", "Venkatesh", "Ramesh", "Prasad", "Anil Kumar", "Kishore", "Mahesh",
  "Rajesh", "Satish", "Nagaraju", "Koteswara Rao", "Sambasiva Rao", "Venkata Ramana", "Chandra Sekhar", "Hari Krishna", "Murali",
  "Siva Prasad", "Gopi Krishna", "Pavan Kumar", "Sai Kumar", "Nageswara Rao", "Satyanarayana", "Subba Rao", "Anjaneyulu", "Rambabu",
  "Phani Kumar", "Vamsi Krishna", "Durga Prasad", "Rama Krishna"];
const SURNAMES = ["Kolli", "Vemuri", "Gadde", "Pinnamaneni", "Nadendla", "Bandaru", "Chalasani", "Yarlagadda", "Kodali", "Maddala",
  "Tummala", "Velaga", "Grandhi", "Pothuri", "Mandava", "Kancharla", "Alapati", "Sunkara", "Bollineni", "Paruchuri", "Ravuri",
  "Mutyala", "Kakarla", "Jampani", "Uppalapati", "Devineni", "Kanumuri", "Penumatsa", "Gorantla", "Nimmagadda", "Vallabhaneni",
  "Kotha", "Bellamkonda", "Tadepalli", "Akkineni", "Ghanta"];
const MUSLIM_F = ["Fathima", "Rehana", "Nasreen", "Ayesha", "Shabana", "Salma"];
const MUSLIM_M = ["Basha", "Khaja Mohiddin", "Rafi", "Kareem", "Ismail"];
const CHRISTIAN_F = ["Mary Suneetha", "Grace Rani", "Esther Kumari", "Ruth Sujatha"];
const CHRISTIAN_SURNAMES = ["Gollapalli", "Katuri", "Pilli", "Devarapalli"];
const GIRLS = ["Harshitha", "Lasya", "Sahasra", "Nithya Sri", "Varshini", "Akshaya", "Charitha", "Jahnavi", "Hasini", "Deekshitha", "Tanvi"];
const BOYS = ["Charan", "Rithvik", "Sai Teja", "Abhiram", "Karthikeya", "Lohith", "Manoj", "Yashwanth", "Vihaan", "Akhil", "Jaswanth"];

const PLACES = [
  ...Array(9).fill(["", "Gudivada", "Krishna"]),
  ["Bommuluru", "Gudivada", "Krishna"], ["Lingavaram", "Gudivada", "Krishna"], ["Chowtapalli", "Gudivada", "Krishna"],
  ["Valivarthipadu", "Gudivada", "Krishna"], ["Nandivada", "Nandivada", "Krishna"], ["Janardhanapuram", "Nandivada", "Krishna"],
  ["Gudlavalleru", "Gudlavalleru", "Krishna"], ["Pedaparupudi", "Pedaparupudi", "Krishna"], ["Pamarru", "Pamarru", "Krishna"],
  ["Vuyyuru", "Vuyyuru", "Krishna"], ["Mudinepalli", "Mudinepalli", "Eluru"], ["Kaikaluru", "Kaikaluru", "Eluru"],
  ["Mandavalli", "Mandavalli", "Eluru"], ["Pedana", "Pedana", "Krishna"]
];
const STREETS = ["Eluru Road", "Bantumilli Road", "Rajendra Nagar", "Gandhi Nagar", "Mandapati Street", "Netaji Nagar", "Bus Stand Road",
  "Ramalayam Street", "Church Street", "Market Yard Road", "Sivalayam Street", "Ward 12, Ambedkar Colony"];
const REFERRALS = ["Dr M. Rama Rao, Pamarru", "Dr B. Suneetha, Nandivada", "Dr Ch. Venkat, Kaikaluru", "PHC Gudlavalleru"];
const BLOOD = [["O+", 35], ["B+", 30], ["A+", 20], ["AB+", 7], ["O-", 3], ["B-", 2], ["A-", 2], ["AB-", 1]];

const DEPARTMENTS = ["PAEDIATRICS", "GENERAL MEDICINE"];
const DOCTORS = [
  { key: "anitha", name: "Dr P. Anitha Reddy", qualification: "MD (Paediatrics)", department: "PAEDIATRICS", visits: 2, days: 5 },
  { key: "srinivas", name: "Dr K. Srinivasa Rao", qualification: "MD (General Medicine)", department: "GENERAL MEDICINE", visits: 2, days: 7 }
];
const BEDS = [
  ...[1, 2, 3, 4, 5, 6].map((n) => ["General Ward", `G-${n}`, 800]),
  ...[1, 2, 3].map((n) => ["Private Room", `P-${n}`, 2000]),
  ...[1, 2].map((n) => ["Labour Ward", `L-${n}`, 1500])
];
const SERVICES = [
  ["USG Obstetric scan", "Scan", 800], ["USG Pelvis", "Scan", 900], ["Follicular study", "Scan", 600],
  ["CBC", "Lab", 250], ["CUE (urine routine)", "Lab", 120], ["RBS (blood sugar)", "Lab", 80], ["TSH", "Lab", 350],
  ["Blood grouping & Rh", "Lab", 100], ["HIV, HBsAg, HCV", "Lab", 600], ["Hb%", "Lab", 60], ["Urine pregnancy test", "Lab", 100],
  ["Pap smear", "Lab", 500], ["ECG", "Lab", 250], ["Injection TT", "Procedure", 50], ["Nebulisation", "Procedure", 100],
  ["Normal delivery charges", "IPD", 12000], ["Labour room charges", "IPD", 2500], ["Caesarean section (LSCS)", "IPD", 30000],
  ["Operation theatre charges", "IPD", 6000], ["Anaesthesia charges", "IPD", 5000], ["Laparoscopic hysterectomy (TLH)", "IPD", 45000],
  ["Laparoscopic ovarian cystectomy", "IPD", 35000], ["D&C procedure", "IPD", 6000], ["Nursing charges (per day)", "IPD", 300],
  ["Doctor visit (IP)", "IPD", 500], ["Paediatrician visit (newborn)", "IPD", 500], ["Iron sucrose injection", "IPD", 900],
  ["IV fluids", "IPD", 350]
];
const RECEPTIONISTS = [["sravani", "K. Sravani"], ["lavanya", "P. Lavanya"]];

const GYN = [
  { c: () => `ANC check-up, ${int(3, 9)} months pregnant`, s: [["USG Obstetric scan", 0.4], ["CBC", 0.25], ["CUE (urine routine)", 0.25], ["Injection TT", 0.1]], pregnant: true },
  { c: () => "Missed periods, home pregnancy test positive", s: [["USG Obstetric scan", 0.5], ["Blood grouping & Rh", 0.3], ["HIV, HBsAg, HCV", 0.3]], pregnant: true },
  { c: () => "Irregular periods for 6 months", s: [["USG Pelvis", 0.5], ["TSH", 0.4]] },
  { c: () => "PCOD follow-up, weight gain", s: [["USG Pelvis", 0.3]] },
  { c: () => "White discharge and itching", s: [["CUE (urine routine)", 0.3]] },
  { c: () => "Lower abdominal pain since 3 days", s: [["USG Pelvis", 0.6], ["CUE (urine routine)", 0.3]] },
  { c: () => "Heavy bleeding during periods", s: [["USG Pelvis", 0.6], ["Hb%", 0.5]] },
  { c: () => "Trying to conceive for 2 years", s: [["Follicular study", 0.4], ["TSH", 0.3]] },
  { c: () => "Post-natal check-up", s: [] },
  { c: () => "Burning while passing urine", s: [["CUE (urine routine)", 0.7]] }
];
const MENOPAUSE = { c: () => "Hot flushes and irregular periods", s: [["Pap smear", 0.3], ["USG Pelvis", 0.3]] };
const PAEDS = [
  { c: () => "Fever and cold for 2 days", s: [["CBC", 0.2]], fever: true },
  { c: () => "Cough and wheezing", s: [["Nebulisation", 0.5]] },
  { c: () => "Loose motions since yesterday", s: [] },
  { c: () => "Vaccination due", s: [] },
  { c: () => "Not feeding well, crying at night", s: [] },
  { c: () => "Skin rash on hands and legs", s: [] }
];
const GM = [
  { c: () => "Fever with body pains", s: [["CBC", 0.5]], fever: true },
  { c: () => "BP check-up", s: [["ECG", 0.2]] },
  { c: () => "Sugar follow-up", s: [["RBS (blood sugar)", 0.8]] },
  { c: () => "Headache and giddiness", s: [["ECG", 0.15]] },
  { c: () => "Knee and joint pains", s: [] },
  { c: () => "Acidity and stomach pain", s: [] }
];
const REVIEW = ["Review with scan report", "Review with lab reports", "Follow-up after medicines", "Review, feeling better"];
const NARRATION = ["Advised iron and folic acid tablets.", "Review after 1 week with reports.", "Diet and exercise advised.",
  "Medicines for 5 days.", "Next ANC visit after 4 weeks.", ""];

const usedMobiles = new Set();
function mobile() {
  for (;;) {
    const m = `${pick([9, 9, 8, 7, 6])}${String(int(0, 999999999)).padStart(9, "0")}`;
    if (!usedMobiles.has(m)) { usedMobiles.add(m); return m; }
  }
}
function address(village) {
  return village ? `${int(1, 9)}-${int(10, 140)}, ${pick(["Main Road", "Near Ramalayam", "SC Colony", "Panchayat Office Street"])}`
    : `D.No ${int(1, 14)}-${int(1, 30)}-${int(1, 120)}, ${pick(STREETS)}`;
}
function dobFor(today, years, months = int(0, 11)) {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() - years);
  d.setUTCMonth(d.getUTCMonth() - months);
  d.setUTCDate(int(1, 28));
  return d.toISOString().slice(0, 10);
}

function newPatient(kind, today) {
  const [village, town, district] = pick(PLACES);
  const base = { mobile: mobile(), phone: chance(0.1) ? mobile() : "", village, town, district, address: address(village),
    blood_group: chance(0.6) ? weighted(BLOOD) : "", dob: null, age_years: null };
  const religion = weighted([["hindu", 86], ["muslim", 8], ["christian", 6]]);
  const surname = religion === "muslim" ? "Shaik" : religion === "christian" ? pick(CHRISTIAN_SURNAMES) : pick(SURNAMES);
  const man = () => (religion === "muslim" ? pick(MUSLIM_M) : pick(MALE));
  const setAge = (years) => { if (chance(0.2)) base.dob = dobFor(today, years); else base.age_years = years; };
  if (kind === "paeds") {
    const girl = chance(0.5);
    const years = weighted([[0, 3], [1, 3], [2, 2], [3, 2], [5, 2], [7, 1], [10, 1]]);
    if (years === 0) base.dob = dobFor(today, 0, int(1, 10)); else setAge(years);
    return { ...base, title: girl ? "Baby" : "Master", first_name: girl ? pick(GIRLS) : pick(BOYS), surname, gender: girl ? "Female" : "Male",
      relation_type: girl ? "D/O" : "S/O", relation_name: man(), age: years };
  }
  if (kind === "gm" && chance(0.5)) {
    const years = int(28, 72);
    setAge(years);
    return { ...base, title: "Mr.", first_name: man(), surname, gender: "Male", relation_type: "S/O", relation_name: man(), age: years };
  }
  const unmarried = kind === "gyn" && chance(0.14);
  const years = unmarried ? int(14, 23) : kind === "gm" ? int(30, 70) : weighted([[int(19, 30), 6], [int(31, 44), 3], [int(45, 56), 1]]);
  setAge(years);
  const first = religion === "muslim" ? pick(MUSLIM_F) : religion === "christian" ? pick(CHRISTIAN_F) : pick(FEMALE);
  return { ...base, title: unmarried ? "Miss" : "Mrs.", first_name: first, surname, gender: "Female",
    relation_type: unmarried ? "D/O" : "W/O", relation_name: man(), age: years };
}

function vitals(p, kind, fever) {
  const child = kind === "paeds";
  const age = p.age;
  const weight = child ? (age === 0 ? int(35, 90) / 10 : 8 + age * 2.2 + int(-10, 10) / 10) : int(42, 82);
  return {
    temp: fever ? pick(["100.2", "100.8", "101.4", "102.0"]) : pick(["98.2", "98.4", "98.6", "98.8"]),
    weight_kg: Math.round(weight * 10) / 10,
    height_cm: child ? null : (p.gender === "Male" ? int(158, 178) : int(145, 166)),
    bp: child ? "" : `${int(10, 14) * 10}/${int(6, 9) * 10}`
  };
}

function payMode() {
  const mode = weighted([["Cash", 65], ["UPI", 30], ["Card", 5]]);
  const reference = mode === "UPI" ? String(int(100000, 999999)) + String(int(100000, 999999)) : mode === "Card" ? `XX${int(1000, 9999)}` : "";
  return { mode, reference };
}

function plan(today, nowMinutes) {
  const patients = [];
  const events = [];
  let order = 0;
  const push = (event) => events.push({ ...event, order: order++ });
  const addPatient = (kind) => {
    const p = { key: patients.length, kind, ...newPatient(kind, today), pkg: {} };
    patients.push(p);
    return p;
  };
  const doctorSpec = { kiranmai: { visits: 3, days: 7, kind: "gyn" }, anitha: { visits: 2, days: 5, kind: "paeds" }, srinivas: { visits: 2, days: 7, kind: "gm" } };

  for (let offset = DAYS - 1; offset >= 0; offset--) {
    const day = addDays(today, -offset);
    const count = isSunday(day) ? int(3, 6) : int(10, 17);
    const times = Array.from({ length: count }, () => (chance(0.7) ? int(9 * 60, 13 * 60 + 30) : int(17 * 60, 20 * 60)))
      .filter((m) => offset > 0 || m < nowMinutes - 10)
      .sort((a, b) => a - b);
    for (const minutes of times) {
      const doctor = weighted([["kiranmai", 70], ["anitha", 18], ["srinivas", 12]]);
      const spec = doctorSpec[doctor];
      const r = rand();
      let patient = null;
      let kind = "new";
      if (r < 0.28) {
        const open = patients.filter((p) => p.kind === spec.kind && p.pkg[doctor] && p.pkg[doctor].till >= day && p.pkg[doctor].used < spec.visits && p.pkg[doctor].day < day);
        if (open.length) { patient = pick(open); kind = "review"; }
      } else if (r < 0.36) {
        const old = patients.filter((p) => p.kind === spec.kind && p.pkg[doctor] && p.pkg[doctor].till < day);
        if (old.length) patient = pick(old);
      }
      if (!patient) patient = addPatient(spec.kind);
      const visit = { type: "op", at: at(day, minutes), day, patient: patient.key, doctor, kind, items: [], key: `v${order}` };
      if (kind === "review") {
        visit.reviewOf = patient.pkg[doctor].visit;
        patient.pkg[doctor].used++;
        visit.complaint = pick(REVIEW);
      } else {
        const list = spec.kind === "gyn" ? (patient.age >= 45 ? [...GYN.filter((g) => !g.pregnant), MENOPAUSE] : patient.title === "Miss" ? GYN.filter((g) => !g.pregnant) : GYN)
          : spec.kind === "paeds" ? PAEDS : GM;
        const complaint = pick(list);
        visit.complaint = complaint.c();
        visit.fever = Boolean(complaint.fever);
        visit.items.push({ description: "Consultancy Fee", qty: 1, rate: FEE });
        for (const [service, p] of complaint.s) if (chance(p)) visit.items.push({ service });
        Object.assign(visit, payMode());
        visit.narration = spec.kind === "gyn" ? pick(NARRATION) : "";
        patient.pkg[doctor] = { visit: visit.key, day, till: addDays(day, spec.days), used: 1 };
        if (patient.pregnant === undefined) patient.pregnant = complaint.pregnant === true;
      }
      visit.vitals = vitals(patient, spec.kind, visit.fever);
      visit.referral = chance(0.08) ? pick(REFERRALS) : "";
      push(visit);
    }
  }
  const cancellable = events.filter((e) => e.kind === "new" && e.day < today);
  for (const reason of ["Duplicate entry, registered twice", "Patient left before consultation"]) {
    const e = pick(cancellable);
    if (!events.some((x) => x.reviewOf === e.key)) e.cancel = reason;
  }

  const firstSeen = new Map();
  for (const e of events) if (!firstSeen.has(e.patient)) firstSeen.set(e.patient, e.at);
  const opPatientsBefore = (day, filter) => patients.filter((p) => filter(p) && firstSeen.get(p.key) && firstSeen.get(p.key) < at(day, 0));

  const IPD = [
    { off: 27, type: "normal", days: 2 }, { off: 24, type: "dnc", days: 1 }, { off: 22, type: "lscs", days: 4 },
    { off: 19, type: "hyperemesis", days: 2, discount: 500 }, { off: 17, type: "normal", days: 2 }, { off: 15, type: "tlh", days: 4 },
    { off: 12, type: "child", days: 2 }, { off: 10, type: "lscs", days: 5 }, { off: 8, type: "normal", days: 2 },
    { off: 6, type: "anaemia", days: 2, discount: 300 }, { off: 5, type: "cystectomy", days: 3 },
    { off: 2, type: "lscs", current: true }, { off: 1, type: "fever", current: true }, { off: 0, type: "labour", current: true },
    { off: 0, type: "child", current: true }
  ];
  const T = {
    normal: { ward: "Labour Ward", doctor: "kiranmai", advance: 5000, reason: "Term pregnancy with labour pains",
      items: (n) => [["Normal delivery charges"], ["Labour room charges"], ["Paediatrician visit (newborn)"], ["Medicines and consumables", int(30, 55) * 100], ...daily(n)],
      summary: () => ({ diagnosis: `G${int(1, 3)}P${int(0, 1)}, term pregnancy. Normal vaginal delivery, live ${pick(["male", "female"])} baby, ${int(26, 34) / 10} kg`,
        procedures: "Normal vaginal delivery with episiotomy", treatment: "Inj. oxytocin, antibiotics, analgesics",
        condition_on_discharge: "Mother and baby stable", medications: "Tab. Cefixime 200 mg, twice a day, 5 days\nTab. Paracetamol 650 mg, when needed\nTab. Iron + folic acid, once a day, 3 months",
        advice: "Breastfeed every 2 hours. Perineal hygiene. Review after 1 week." }) },
    lscs: { ward: "Private Room", doctor: "kiranmai", advance: 15000, reason: "Term pregnancy, previous LSCS, elective caesarean",
      items: (n) => [["Caesarean section (LSCS)"], ["Operation theatre charges"], ["Anaesthesia charges"], ["Paediatrician visit (newborn)"], ["Medicines and consumables", int(80, 120) * 100], ...daily(n)],
      summary: () => ({ diagnosis: `G2P1L1, previous LSCS, term pregnancy. Live ${pick(["male", "female"])} baby, ${int(27, 35) / 10} kg`,
        procedures: "Elective lower segment caesarean section under spinal anaesthesia", treatment: "IV antibiotics, IV fluids, analgesics",
        condition_on_discharge: "Stable, wound healthy", medications: "Tab. Cefuroxime 500 mg, twice a day, 5 days\nTab. Aceclofenac + Paracetamol, twice a day, 3 days\nTab. Iron + calcium, once a day, 3 months",
        advice: "Suture removal on day 7. Avoid lifting weights for 6 weeks. Review after 1 week." }) },
    dnc: { ward: "General Ward", doctor: "kiranmai", advance: 12000, reason: "Missed abortion at 9 weeks",
      items: () => [["D&C procedure"], ["Anaesthesia charges", 2500], ["Medicines and consumables", 1200]],
      summary: () => ({ diagnosis: "Missed abortion, 9 weeks", procedures: "Dilatation and curettage under short general anaesthesia",
        treatment: "Antibiotics, analgesics", condition_on_discharge: "Stable, minimal bleeding", medications: "Tab. Doxycycline 100 mg, twice a day, 5 days\nTab. Mefenamic acid, when needed",
        advice: "Review after 2 weeks. Come immediately if heavy bleeding or fever." }) },
    hyperemesis: { ward: "General Ward", doctor: "kiranmai", advance: 3000, reason: "Excessive vomiting in early pregnancy, unable to eat",
      items: (n) => [["IV fluids", null, 4], ["Medicines and consumables", 1500], ...daily(n)],
      summary: () => ({ diagnosis: "Hyperemesis gravidarum, 8 weeks pregnancy", procedures: "", treatment: "IV fluids, inj. ondansetron, inj. pantoprazole",
        condition_on_discharge: "Tolerating oral feeds", medications: "Tab. Doxinate, at night, 10 days\nTab. Folic acid 5 mg, once a day",
        advice: "Small frequent meals. Review after 2 weeks with scan." }) },
    tlh: { ward: "Private Room", doctor: "kiranmai", advance: 20000, reason: "Fibroid uterus with heavy menstrual bleeding",
      items: (n) => [["Laparoscopic hysterectomy (TLH)"], ["Operation theatre charges"], ["Anaesthesia charges"], ["Medicines and consumables", int(90, 130) * 100], ...daily(n)],
      summary: () => ({ diagnosis: "Multiple fibroid uterus with menorrhagia", procedures: "Total laparoscopic hysterectomy with bilateral salpingectomy",
        treatment: "IV antibiotics, analgesics, 1 unit blood transfusion", condition_on_discharge: "Stable, port sites healthy",
        medications: "Tab. Cefuroxime 500 mg, twice a day, 5 days\nTab. Paracetamol 650 mg, three times a day, 3 days\nTab. Iron, once a day, 1 month",
        advice: "Avoid heavy work for 6 weeks. Histopathology report to be collected. Review after 1 week." }) },
    cystectomy: { ward: "Private Room", doctor: "kiranmai", advance: 15000, reason: "Right ovarian cyst, 6 cm",
      items: (n) => [["Laparoscopic ovarian cystectomy"], ["Operation theatre charges"], ["Anaesthesia charges"], ["Medicines and consumables", int(60, 90) * 100], ...daily(n)],
      summary: () => ({ diagnosis: "Right ovarian dermoid cyst", procedures: "Laparoscopic right ovarian cystectomy", treatment: "IV antibiotics, analgesics",
        condition_on_discharge: "Stable", medications: "Tab. Cefixime 200 mg, twice a day, 5 days\nTab. Paracetamol 650 mg, when needed", advice: "Review after 1 week with biopsy report." }) },
    anaemia: { ward: "General Ward", doctor: "kiranmai", advance: 3000, reason: "Severe anaemia in pregnancy, Hb 7.2",
      items: (n) => [["Iron sucrose injection", null, 2], ["Hb%", null, 2], ["Medicines and consumables", 900], ...daily(n)],
      summary: () => ({ diagnosis: "Moderate anaemia in pregnancy, 30 weeks", procedures: "", treatment: "Inj. iron sucrose 200 mg × 2 doses",
        condition_on_discharge: "Stable, Hb 8.4", medications: "Tab. Ferrous ascorbate, twice a day, 1 month\nTab. Calcium, once a day", advice: "Iron-rich diet. Next dose after 1 week. ANC review after 2 weeks." }) },
    child: { ward: "General Ward", doctor: "anitha", advance: 2000, reason: "High fever with vomiting and dehydration", child: true,
      items: (n) => [["IV fluids", null, 3], ["CBC"], ["Medicines and consumables", 1400], ...daily(n)],
      summary: () => ({ diagnosis: "Acute gastroenteritis with moderate dehydration", procedures: "", treatment: "IV fluids, inj. ondansetron, ORS, zinc",
        condition_on_discharge: "Afebrile, taking feeds well", medications: "Syp. Paracetamol 5 ml, when fever\nORS, after every loose stool\nSyp. Zinc 5 ml, once a day, 14 days",
        advice: "Plenty of fluids. Review after 3 days or earlier if vomiting." }) },
    fever: { ward: "General Ward", doctor: "srinivas", advance: 3000, reason: "Fever for 5 days with chills, suspected typhoid", gm: true, items: (n) => [["CBC"], ["IV fluids", null, 2], ["Medicines and consumables", 1600], ...daily(n)] },
    labour: { ward: "Labour Ward", doctor: "kiranmai", advance: 5000, reason: "Term pregnancy, labour pains since early morning", items: () => [["Labour room charges"]] }
  };
  function daily(n) {
    const rows = [];
    for (let d = 0; d < n; d++) rows.push(["Nursing charges (per day)", null, 1, d], ["Doctor visit (IP)", null, 1, d]);
    return rows;
  }

  const bedBusy = new Map();
  for (const a of IPD) {
    const t = T[a.type];
    const day = addDays(today, -a.off);
    const admitMin = a.off === 0 ? Math.min(int(7 * 60, 10 * 60), nowMinutes - 60) : int(6 * 60, 20 * 60);
    const admitAt = at(day, admitMin);
    const dischargeAt = a.current ? null : at(addDays(day, a.days), int(10 * 60, 13 * 60));
    const beds = BEDS.filter(([ward]) => ward === t.ward).map(([ward, no]) => `${ward}|${no}`);
    const bed = beds.find((b) => (bedBusy.get(b) || []).every(([s, e]) => (dischargeAt || "9999") <= s || admitAt >= e)) || beds[0];
    bedBusy.set(bed, [...(bedBusy.get(bed) || []), [admitAt, dischargeAt || "9999"]]);
    const kind = t.child ? "paeds" : t.gm ? "gm" : "gyn";
    const pool = opPatientsBefore(day, (p) => p.kind === kind && !p.admitted && (kind !== "gyn" || (["normal", "lscs", "labour", "anaemia", "hyperemesis"].includes(a.type) ? p.pregnant && p.age < 40 : p.age >= 25)));
    const patient = pool.length && chance(0.7) ? pick(pool) : addPatient(kind);
    if (a.current) patient.admitted = true;
    if (!firstSeen.has(patient.key)) firstSeen.set(patient.key, admitAt);
    const key = `a${order}`;
    const stay = a.current ? Math.max(1, a.off) : a.days;
    push({ type: "admit", at: admitAt, key, patient: patient.key, doctor: t.doctor, bed, reason: t.reason, current: Boolean(a.current),
      attendant: patient.relation_name ? [patient.relation_name, patient.relation_type === "W/O" ? "Husband" : "Father"] : ["", ""] });
    push({ type: "pay", at: addMinutes(admitAt, 15), admission: key, patient: patient.key, kind: "advance", amount: t.advance, ...payMode() });
    for (const [service, rate, qty = 1, dayIndex = 0] of t.items(stay)) {
      const when = addMinutes(admitAt, dayIndex * 1440 + 60);
      if (new Date(when) > new Date()) continue;
      push({ type: "item", at: when, admission: key, service, rate, qty });
    }
    if (!a.current) push({ type: "discharge", at: dischargeAt, admission: key, patient: patient.key, summary: t.summary(), discount: a.discount || 0, followUp: addDays(addDays(day, a.days), 7) });
  }

  const CONCERNS = ["Adolescent health and HPV vaccination", "PCOD treatment", "Infertility treatment", "High-risk pregnancy care",
    "Normal deliveries and caesarean sections", "Gynaecological problems", "Menopause care", "Laparoscopic surgeries"];
  const NOTES = ["", "", "Please call after 6 pm", "First pregnancy, want to know about scans", "Periods delayed by 2 weeks", "Can I come on Sunday?",
    "Mother-in-law will also come", "Calling from Hyderabad, coming home next week"];
  for (let i = 0; i < 14; i++) {
    const off = 13 - i;
    const day = addDays(today, -off);
    const minutes = off === 0 ? Math.max(8 * 60, nowMinutes - int(30, 240)) : int(7 * 60, 22 * 60);
    const status = off <= 2 ? "new" : weighted([["contacted", 3], ["booked", 4], ["closed", 2]]);
    push({ type: "request", at: at(day, minutes), status, concern: chance(0.85) ? pick(CONCERNS) : "", mode: pick(["video", "phone", "phone"]),
      preferred_day: addDays(day, int(1, 3)), slot: pick(["morning", "afternoon", "evening"]), doctor_pref: chance(0.5) ? "Dr Guntur Kiranmai" : "",
      name: `${pick(FEMALE)} ${pick(SURNAMES)}`, phone: mobile(), note: pick(NOTES), lang: chance(0.35) ? "te" : "en",
      staff_note: status === "booked" ? "Called back, booked OP visit" : status === "contacted" ? "Called, will confirm the day" : status === "closed" ? "Not reachable after 3 calls" : "" });
  }

  events.sort((a, b) => new Date(a.at) - new Date(b.at) || a.order - b.order);
  return { patients, events, firstSeen };
}

async function sequenceState(t, seq) {
  const row = await t.one(`select last_value, is_called from ${seq}`);
  return row.is_called ? row.last_value + 1 : row.last_value;
}

async function seedData() {
  const existing = await db.one("select value from settings where key = $1", [KEY]);
  if (existing) throw new Error("Mock data is already loaded. Run `node tools/mock-data.js clean` first.");
  const admin = await db.one("select id from users where role = 'admin' and active order by id limit 1");
  const kiranmai = await db.one("select id, department_id from doctors where name = 'Dr G. Kiranmai'");
  if (!kiranmai) throw new Error("Dr G. Kiranmai is missing from doctors.");

  const today = istDay();
  const nowParts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date()).split(":");
  const nowMinutes = Number(nowParts[0]) * 60 + Number(nowParts[1]);
  const { patients, events, firstSeen } = plan(today, nowMinutes);

  const passwords = [];
  for (const [username, fullName] of RECEPTIONISTS) {
    const password = auth.tempPassword();
    passwords.push([username, fullName, password, await auth.hashPassword(password)]);
  }

  const started = Date.now();
  const summary = await db.tx(async (t) => {
    const ids = { users: [], departments: [], doctors: [], services: [], beds: [], patients: [], op_visits: [], admissions: [], payments: [], consultation_requests: [] };
    const sequences = {
      patient_no_seq: await sequenceState(t, "patient_no_seq"),
      ip_no_seq: await sequenceState(t, "ip_no_seq"),
      receipt_no_seq: await sequenceState(t, "receipt_no_seq")
    };
    const counters = new Set();

    await t.query("update doctors set consultation_fee = $2 where id = $1", [kiranmai.id, FEE]);

    const users = {};
    for (const [username, fullName, , hash] of passwords) {
      const row = await t.one(
        `insert into users (username, full_name, role, password_hash) values ($1, $2, 'receptionist', $3)
         on conflict (username) do nothing returning id`, [username, fullName, hash]);
      if (row) ids.users.push(row.id);
      users[username] = row ? row.id : (await t.one("select id from users where username = $1", [username])).id;
    }
    const byTime = (iso) => (new Date(iso).getUTCHours() * 60 + new Date(iso).getUTCMinutes() + 330) % 1440 < 14 * 60 ? users.sravani : users.lavanya;

    const departments = {};
    for (const name of DEPARTMENTS) {
      const row = await t.one("insert into departments (name) values ($1) on conflict (name) do nothing returning id", [name]);
      if (row) ids.departments.push(row.id);
      departments[name] = row ? row.id : (await t.one("select id from departments where name = $1", [name])).id;
    }
    const doctors = { kiranmai: { id: kiranmai.id, department_id: kiranmai.department_id, visits: 3, days: 7 } };
    for (const d of DOCTORS) {
      const row = await t.one(
        `insert into doctors (name, qualification, department_id, consultation_fee, visits_allowed, validity_days)
         values ($1, $2, $3, $4, $5, $6) returning id, department_id`,
        [d.name, d.qualification, departments[d.department], FEE, d.visits, d.days]);
      ids.doctors.push(row.id);
      doctors[d.key] = { id: row.id, department_id: row.department_id, visits: d.visits, days: d.days };
    }
    const services = {};
    for (const [name, category, rate] of SERVICES) {
      const row = await t.one("insert into services (name, category, rate) values ($1, $2, $3) on conflict (name) do nothing returning id, rate", [name, category, rate]);
      if (row) ids.services.push(row.id);
      services[name] = row || (await t.one("select id, rate from services where name = $1", [name]));
    }
    const beds = {};
    for (const [ward, bedNo, rate] of BEDS) {
      const row = await t.one("insert into beds (ward, bed_no, daily_rate) values ($1, $2, $3) on conflict (ward, bed_no) do nothing returning id, daily_rate", [ward, bedNo, rate]);
      if (row) ids.beds.push(row.id);
      beds[`${ward}|${bedNo}`] = row || (await t.one("select id, daily_rate from beds where ward = $1 and bed_no = $2", [ward, bedNo]));
    }

    const patientIds = new Map();
    async function patientId(key, when) {
      if (patientIds.has(key)) return patientIds.get(key);
      const p = patients[key];
      const created = firstSeen.get(key) || when;
      const row = await t.one(
        `insert into patients (title, first_name, surname, gender, dob, age_years, relation_type, relation_name, mobile, phone, address,
           village, town, district, blood_group, created_by, updated_by, created_at, updated_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $16, $17, $17) returning id`,
        [p.title, p.first_name, p.surname, p.gender, p.dob, p.age_years, p.relation_type, p.relation_name, p.mobile, p.phone, p.address,
          p.village, p.town, p.district, p.blood_group, byTime(created), created]);
      ids.patients.push(row.id);
      patientIds.set(key, row.id);
      return row.id;
    }
    async function pay(patient, { op_visit_id = null, admission_id = null, kind, amount, mode, reference, when }) {
      const row = await t.one(
        `insert into payments (patient_id, op_visit_id, admission_id, kind, amount, mode, reference, received_at, created_by)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
        [patient, op_visit_id, admission_id, kind, amount, mode, reference, when, byTime(when)]);
      ids.payments.push(row.id);
      return row.id;
    }
    async function item(target, { service, description, qty = 1, rate, when }) {
      const s = service ? services[service] : null;
      await t.query(
        `insert into bill_items (op_visit_id, admission_id, service_id, description, qty, rate, charged_on, created_by, created_at)
         values ($1, $2, $3, $4, $5, $6, ($7::timestamptz at time zone 'Asia/Kolkata')::date, $8, $7)`,
        [target.op_visit_id || null, target.admission_id || null, s ? s.id : null, description || service, qty, rate ?? (s ? s.rate : 0), when, byTime(when)]);
    }

    const visitIds = new Map();
    const admissions = new Map();
    let reviews = 0;
    let opTotal = 0;
    for (const e of events) {
      if (e.type === "op") {
        const doctor = doctors[e.doctor];
        const patient = await patientId(e.patient, e.at);
        const counter = await t.one(
          `insert into counters (name, period, n) values ('opd', $1, 1)
           on conflict (name, period) do update set n = counters.n + 1 returning n`, [e.day]);
        counters.add(e.day);
        const v = e.vitals;
        const row = await t.one(
          `insert into op_visits (visit_day, reg_seq, patient_id, visited_at, department_id, doctor_id, referral_doctor, kind, review_of,
             visits_allowed, valid_till, temp, weight_kg, height_cm, bp, complaint, narration, status, cancel_reason, created_by, updated_by, created_at, updated_at)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $20, $4, $4) returning id`,
          [e.day, counter.n, patient, e.at, doctor.department_id, doctor.id, e.referral, e.kind, e.reviewOf ? visitIds.get(e.reviewOf) : null,
            e.kind === "new" ? doctor.visits : null, e.kind === "new" ? addDays(e.day, doctor.days) : null,
            v.temp, v.weight_kg, v.height_cm, v.bp, e.complaint, e.narration || "", e.cancel ? "cancelled" : "active", e.cancel || "", byTime(e.at)]);
        ids.op_visits.push(row.id);
        visitIds.set(e.key, row.id);
        if (e.kind === "review") { reviews++; continue; }
        let total = 0;
        for (const it of e.items) {
          const rate = it.rate ?? services[it.service].rate;
          total += rate * (it.qty || 1);
          await item({ op_visit_id: row.id }, { ...it, rate, when: e.at });
        }
        const paymentId = await pay(patient, { op_visit_id: row.id, kind: "op", amount: total, mode: e.mode, reference: e.reference, when: e.at });
        if (e.cancel) {
          await t.query("update payments set cancelled_at = $2, cancelled_by = $3, cancel_reason = $4 where id = $1",
            [paymentId, addMinutes(e.at, 20), admin.id, `Visit cancelled: ${e.cancel}`]);
        } else opTotal += total;
      } else if (e.type === "admit") {
        const doctor = doctors[e.doctor];
        const patient = await patientId(e.patient, e.at);
        const bed = beds[e.bed];
        const row = await t.one(
          `insert into admissions (patient_id, admitted_at, department_id, doctor_id, bed_id, bed_rate, reason, attendant_name, attendant_relation,
             attendant_mobile, created_by, updated_by, created_at, updated_at)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $11, $2, $2) returning id`,
          [patient, e.at, doctor.department_id, doctor.id, bed.id, bed.daily_rate, e.reason, e.attendant[0], e.attendant[1], patients[e.patient].mobile, byTime(e.at)]);
        ids.admissions.push(row.id);
        admissions.set(e.key, { id: row.id, patient });
      } else if (e.type === "pay") {
        const a = admissions.get(e.admission);
        await pay(a.patient, { admission_id: a.id, kind: e.kind, amount: e.amount, mode: e.mode, reference: e.reference, when: e.at });
      } else if (e.type === "item") {
        const a = admissions.get(e.admission);
        await item({ admission_id: a.id }, { service: services[e.service] ? e.service : null, description: e.service, qty: e.qty, rate: e.rate, when: e.at });
      } else if (e.type === "discharge") {
        const a = admissions.get(e.admission);
        const s = e.summary;
        await t.query(
          `update admissions set status = 'discharged', discharged_at = $2, discount = $3, diagnosis = $4, procedures = $5, treatment = $6,
             condition_on_discharge = $7, medications = $8, advice = $9, follow_up_on = $10, updated_by = $11, updated_at = $2 where id = $1`,
          [a.id, e.at, e.discount, s.diagnosis, s.procedures, s.treatment, s.condition_on_discharge, s.medications, s.advice, e.followUp, byTime(e.at)]);
        const { bill } = await admissionBill(t, a.id);
        if (bill.balance > 0) await pay(a.patient, { admission_id: a.id, kind: "final", amount: bill.balance, ...payMode(), when: addMinutes(e.at, -20) });
        else if (bill.balance < 0) await pay(a.patient, { admission_id: a.id, kind: "refund", amount: -bill.balance, mode: "Cash", reference: "", when: addMinutes(e.at, -20) });
      } else if (e.type === "request") {
        const handled = e.status !== "new";
        const row = await t.one(
          `insert into consultation_requests (created_at, concern, mode, preferred_day, slot, doctor_pref, name, phone, note, lang, status, staff_note, handled_by, handled_at)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) returning id`,
          [e.at, e.concern, e.mode, e.preferred_day, e.slot, e.doctor_pref, e.name, e.phone, e.note, e.lang, e.status, e.staff_note,
            handled ? byTime(addMinutes(e.at, 90)) : null, handled ? addMinutes(e.at, 90) : null]);
        ids.consultation_requests.push(row.id);
      }
    }

    await t.query("insert into settings (key, value) values ($1, $2)", [KEY, JSON.stringify({ created_at: new Date().toISOString(), ids, sequences, counters: [...counters] })]);
    await t.query("insert into audit_log (user_id, action, entity, detail) values ($1, 'seed', 'mock_data', $2)",
      [admin ? admin.id : null, `${ids.patients.length} patients, ${ids.op_visits.length} OP visits, ${ids.admissions.length} admissions`]);
    return { ids, reviews, opTotal };
  });

  const { ids, reviews, opTotal } = summary;
  console.log(`Mock data loaded in ${Math.round((Date.now() - started) / 1000)} s:`);
  console.log(`  ${ids.patients.length} patients, ${ids.op_visits.length} OP visits (${reviews} free reviews, 2 cancelled), OP collection ₹${opTotal}`);
  console.log(`  ${ids.admissions.length} admissions (4 still admitted), ${ids.payments.length} receipts, ${ids.consultation_requests.length} web requests`);
  console.log(`  ${ids.doctors.length} doctors, ${ids.departments.length} departments, ${ids.services.length} services, ${ids.beds.length} beds`);
  console.log(`Dr G. Kiranmai's consultation fee is now ₹${FEE} (this stays after cleanup).`);
  for (const [username, fullName, password] of passwords) {
    if (ids.users.length) console.log(`Receptionist ${username} (${fullName}): temporary password ${password}`);
  }
  if (!ids.users.length) console.log("Receptionist logins already existed and were left unchanged.");
}

async function removeOrDisable(t, table, id) {
  await t.query("savepoint mock_row");
  try {
    await t.query(`delete from ${table} where id = $1`, [id]);
    await t.query("release savepoint mock_row");
    return "deleted";
  } catch (err) {
    await t.query("rollback to savepoint mock_row");
    if (err.code !== "23503") throw err;
    await t.query(`update ${table} set active = false where id = $1`, [id]);
    return "disabled";
  }
}

async function cleanData() {
  const row = await db.one("select value from settings where key = $1", [KEY]);
  if (!row) { console.log("No mock data is loaded."); return; }
  const { ids, sequences, counters } = JSON.parse(row.value);
  const result = await db.tx(async (t) => {
    const P = ids.patients;
    const visits = (await t.query("select id from op_visits where patient_id = any($1)", [P])).map((r) => r.id);
    const adms = (await t.query("select id from admissions where patient_id = any($1)", [P])).map((r) => r.id);
    const out = {};
    out.payments = (await t.query("delete from payments where patient_id = any($1) or op_visit_id = any($2) or admission_id = any($3) returning id", [P, visits, adms])).length;
    await t.query("delete from bill_items where op_visit_id = any($1) or admission_id = any($2)", [visits, adms]);
    out.admissions = (await t.query("delete from admissions where id = any($1) returning id", [adms])).length;
    out.op_visits = (await t.query("delete from op_visits where id = any($1) returning id", [visits])).length;
    await t.query("update consultation_requests set patient_id = null where patient_id = any($1)", [P]);
    out.requests = (await t.query("delete from consultation_requests where id = any($1) returning id", [ids.consultation_requests])).length;
    out.patients = (await t.query("delete from patients where id = any($1) returning id", [P])).length;
    const kept = [];
    for (const table of ["beds", "services", "doctors", "departments", "users"]) {
      for (const id of ids[table]) if ((await removeOrDisable(t, table, id)) === "disabled") kept.push(`${table} #${id}`);
    }
    for (const period of counters) {
      const max = await t.one("select max(reg_seq) as n from op_visits where visit_day = $1", [period]);
      if (max.n) await t.query("update counters set n = $2 where name = 'opd' and period = $1", [period, max.n]);
      else await t.query("delete from counters where name = 'opd' and period = $1", [period]);
    }
    for (const [seq, table, column] of [["patient_no_seq", "patients", "patient_no"], ["ip_no_seq", "admissions", "ip_no"], ["receipt_no_seq", "payments", "receipt_no"]]) {
      const max = await t.one(`select coalesce(max(${column}), 0) as n from ${table}`);
      await t.query(`select setval('${seq}', $1, false)`, [Math.max(sequences[seq], max.n + 1)]);
    }
    await t.query("delete from settings where key = $1", [KEY]);
    await t.query("insert into audit_log (action, entity, detail) values ('clean', 'mock_data', $1)",
      [`removed ${out.patients} patients, ${out.op_visits} OP visits, ${out.admissions} admissions`]);
    return { out, kept };
  });
  console.log(`Mock data removed: ${result.out.patients} patients, ${result.out.op_visits} OP visits, ${result.out.admissions} admissions, ${result.out.payments} receipts, ${result.out.requests} web requests.`);
  if (result.kept.length) console.log(`Still in use by real records, so switched off instead of deleted: ${result.kept.join(", ")}`);
  console.log("Patient, IP and receipt numbering is back to where it was before the mock data.");
}

async function status() {
  const row = await db.one("select value from settings where key = $1", [KEY]);
  for (const table of ["patients", "op_visits", "admissions", "payments", "consultation_requests", "users", "doctors", "beds", "services"]) {
    console.log(`${table.padEnd(22)} ${(await db.one(`select count(*)::int as n from ${table}`)).n}`);
  }
  console.log(row ? `Mock data loaded at ${JSON.parse(row.value).created_at}.` : "No mock data loaded.");
}

const commands = { seed: seedData, clean: cleanData, status };
module.exports = commands;

if (require.main === module) {
  const command = commands[process.argv[2]];
  if (!command) {
    console.error("Usage: node tools/mock-data.js seed | clean | status");
    process.exit(1);
  }
  command()
    .then(() => db.end())
    .catch(async (err) => {
      console.error(err.message);
      await db.end();
      process.exit(1);
    });
}
