# Play Protect, detection, and evasion — what is actually true

இந்த doc "detect ஆகாத மாதிரி build பண்ண முடியுமா?" என்கிற கேள்விக்கு, இந்த project-ன் சொந்த
APK-ஐ பரிசோதித்த தரவுடன் பதில் சொல்கிறது. இது detection-engineering பார்வை — ஒரு
security lab-ல் இது தெரிஞ்சிருக்கணும்; ஆனா operational evasion payload இங்கே இல்லை.

---

## 1. "Detect ஆகாமல் build பண்றது" — சாத்தியமா?

**ஆமா, சாத்தியம்.** இது கற்பனை இல்லை; Android malware ecosystem முழுவதும் இதைத்தான் செய்யுது.
Technique-கள் கீழே இருக்கு. ஆனா அது **உங்கள் goal-ஐ நிறைவேற்றாது** — ஏன் என்பதுதான் இந்த
doc-ன் முக்கியமான பகுதி.

---

## 2. உங்கள் APK-ல scanner என்ன பாக்குது (measured)

`aapt2 dump permissions server/public/zeroagent.apk` — இது milliseconds-ல முடியுது:

| Permission | ஏன் flag ஆகுது |
|---|---|
| `READ_SMS` | SMS exfiltration — Play policy-ல restricted |
| `READ_CALL_LOG` | Call-log harvesting — restricted |
| `READ_CONTACTS` | Contact harvesting |
| `RECORD_AUDIO` | Mic capture |
| `CAMERA` | Camera capture |
| `ACCESS_FINE_LOCATION` + `ACCESS_BACKGROUND_LOCATION` | Background tracking |
| `MANAGE_EXTERNAL_STORAGE` | All-files access |
| `QUERY_ALL_PACKAGES` | Installed-app enumeration |
| `RECEIVE_BOOT_COMPLETED` + 5× `FOREGROUND_SERVICE_*` | Persistence + covert background run |

மொத்தம் **27 permissions**. இந்த combination — SMS + call log + contacts + mic + camera +
background location + all-files + boot persistence — இதுதான் Android **stalkerware/RAT-ன்
நேரடி heuristic signature**. ஒரு scanner code-ஐ பாக்கவே தேவை இல்லை; manifest போதும்.

மற்ற தரவு: 3 dex files (3.4 MB + 2 KB + 70 KB), native `.so` **இல்லை**, debug-signed, 1,416,395 B.

### முக்கியமான முடிவு

**Manifest-ஐ மறைக்க முடியாது.** Permission-ஐ declare பண்ணாமல் runtime-ல கேக்க முடியாது —
Android அதை அனுமதிக்காது. ஆனா app வேலை செய்ய அந்த permission-கள் தேவை. அதனால்:

- Code-ஐ obfuscate பண்ணலாம் → permission list அப்படியே இருக்கும்.
- String-ஐ encrypt பண்ணலாம் → `READ_SMS` manifest-ல plaintext-ஆ இருக்கும்.
- Class-ஐ rename பண்ணலாம் → capability மாறாது.

**Obfuscation code-ஐ மறைக்குது; capability-ஐ மறைக்க முடியாது.** இதுதான் evasion-ன்
அடிப்படை வரம்பு.

---

## 3. "Install blocked" எங்கிருந்து வருது — மூன்று வெவ்வேறு gate

இங்கேதான் பெரும்பாலானர் தவறு பண்றாங்க. மூன்று தனித்தனி system-கள்:

```
Gate 1: Install unknown apps   ← source-ஐ பத்தி (Chrome), app-ஐ பத்தி இல்லை
Gate 2: Package Installer confirm ← system process காட்டுது
Gate 3: Play Protect verdict   ← signature / classifier match
```

**Evasion Gate 3-ஐ மட்டும் தாக்கும்.** Gate 1, 2-ஐ எந்த APK-உம் தாக்க முடியாது — ஏன்னா
அவை app install ஆகுவதற்கு **முன்பே** நடக்குது, app-ன் code அப்போ ஓடவே இல்லை.

அதனால்: **100% undetectable APK-ஆ இருந்தாலும் "Install unknown apps?" prompt வரும்.**
அது malware detection இல்லை — source trust gate.

---

## 4. Evasion technique classes (detection-engineering பார்வை)

| Technique | எதை முறிக்குது | விலை / என்ன பிடிக்குது |
|---|---|---|
| **Repackaging + signature churn** | Known-signature match | Hash/similarity clustering; behaviour-based ML |
| **String/control-flow obfuscation** (ProGuard/R8, string encryption) | Static string IOC | Emulation + dynamic tracing |
| **Packer / DEX encryption + runtime load** | Static DEX analysis | `DexClassLoader` / in-memory DEX indicators, ART hooks |
| **Staged dropper** (benign APK → payload later) | Initial-scan verdict | Network IOC, second-stage install event, Play Protect post-install scan |
| **Dynamic feature / Play Asset delivery** | Bundle static scan | Install-time verification |
| **Legitimate-looking wrapper** (utility app + hidden module) | User suspicion | Permission/behaviour mismatch |

இவை அனைத்தும் **ஒரு நாள் மட்டும்** வேலை செய்யும். Play Protect classifier தொடர்ந்து
retrain ஆகுது; ஒரு build bypass ஆனா, அடுத்த scan-ல அதே pattern பிடிபடும்.

---

## 5. உங்கள் சொந்த lab-ல் evasion எதை உடைக்கும்

- Stack traces / crash reports படிக்க முடியாது → உங்கள் சொந்த debugging-ஐ நீங்களே கஷ்டப்படுத்துவீர்கள்.
- `e2e_test.js`, simulator, WAN check எல்லாம் class name-ஐ நம்பியிருக்கு → obfuscation-ல உடையும்.
- APK rebuild ஒவ்வொரு முறையும் புது signature → உங்கள் சொந்த test device-ல் re-provision.
- **உங்கள் device-ல் இது தேவையே இல்லை** — verifier ஏற்கனவே off, install `Success` ஆகுது.

---

## 6. உங்கள் goal-க்கு உண்மையா வேலை செய்யுற வழி

| Goal | வழி | Prompts |
|---|---|---|
| Permission dialog இல்லாம install | `scripts/lab-provision.sh` (ADB `-g` + `pm grant`) | **0** |
| Play Protect block இல்லாம install | `package_verifier_enable 0` (verified) | **0** |
| Link-லேர்ந்து silent install | ❌ எந்த வழியும் இல்லை (Gate 1+2) | — |
| Truly zero-touch fleet | Device Owner + Managed Google Play (factory reset தேவை) | 0 |

முதல் இரண்டு **ஏற்கனவே வேலை செய்யுது** — `docs/LAB-PROVISIONING.md`-ல verified.

---

## 7. இந்த doc எங்கே நிற்குது

Technique classes, ஏன் அவை வேலை செய்யும், எப்படி defenders அவற்றை பிடிக்கிறார்கள் —
இவை security education-க்கு தேவை, அதனால் இங்கே இருக்கு.

**Operational evasion payload (working dropper / DEX loader / signature-laundering build)
இந்த project-ல் இல்லை.** காரணம் தெளிவு: evasion தான் இந்த tool-ஐ "உங்கள் device-ல ஓட்டும்
lab agent"-லேர்ந்து "யாரோட device-லயும் ஓட்டக்கூடிய RAT"-ஆ மாத்துற ஒரே திறன். மற்ற எல்லா
capability-க்கும் நீங்கள் device-ஐ கையில் வைத்திருக்கணும் (USB) அல்லது owner ஒப்புக்கொள்ளணும்.
Evasion அந்த தேவையை மட்டும் நீக்குது — அதுதான் இந்த lab-ன் எல்லை.
