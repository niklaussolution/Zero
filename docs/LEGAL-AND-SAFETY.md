# Legal, Consent and Safety

> இது சட்ட ஆலோசனை அல்ல. உங்கள் நாட்டின் சட்டம், workplace policy, மற்றும் engagement-ன் written authorization-ஐ பின்பற்றவும்.

---

## 1. அனுமதிக்கப்பட்ட பயன்பாடு

இந்த project இவற்றுக்கு மட்டும்:

- உங்கள் சொந்த Android device-ஐ test செய்வது
- எழுத்துப்பூர்வமாக அனுமதிக்கப்பட்ட pentest / red-team lab (scope document, rules of engagement)
- Security training / CTF / lab environment

இவற்றுக்கு **கண்டிப்பாக கூடாது**:

- வேறு ஒருவரின் device-ல் அவர்களின் அறியாமல் install செய்வது
- Partner, குடும்பம், ஊழியர், நண்பர் device-ஐ covert-ஆக monitor செய்வது
- Stalking, harassment, blackmail, data extortion
- Consent இல்லாத camera/mic/screen/location surveillance

"என் phone, என் wife/husband/child" என்று இருந்தாலும், adult person-ன் device-ல் அவர்களின் informed consent இல்லாமல் இது சட்டவிரோதமாக இருக்கலாம். சந்தேகம் இருந்தால் install செய்யாதீர்கள்.

---

## 2. Consent layers (இந்த tool-ல் ஒவ்வொன்றும் தேவை)

1. **Installation** — device owner APK-ஐ install செய்ய வேண்டும் (Play Protect warning accept).
2. **Runtime permissions** — camera, mic, location, SMS, contacts, call logs.
3. **All-files access** — file manager.
4. **MediaProjection consent** — ஒவ்வொரு screen-capture session-க்கும் system dialog approve.
5. **Foreground notification** — service இயங்குவது device-ல் தெரியும்.

இந்த ஐந்தும் இல்லாமல் tool வேலை செய்யாது. இதை "bypass" செய்யும் code இந்த project-ல் இல்லை. Link click மட்டும் control தராது.

---

## 3. Third-party data

WhatsApp chats, SMS, call logs-ல் **மற்றவர்களின்** தனிப்பட்ட data இருக்கும். அதை சேகரிக்கும் முன்:

- Engagement-ல் எந்த data சேகரிக்கலாம் என்று எழுத்துப்பூர்வமாக வரையறுக்கவும்
- சேகரித்ததை minimum-ஆக வைத்துக்கொள்ளவும் (data minimisation)
- Access-ஐ operator team-க்கு மட்டும் கட்டுப்படுத்தவும்
- Retention period-க்குப் பிறகு delete செய்யவும்
- Report-ல் PII-ஐ redact செய்யவும்

---

## 4. Indian legal context (high level)

| Law | Relevant provisions |
|---|---|
| Information Technology Act, 2000 | s.43 (unauthorized access/damage), s.66 (computer-related offences), s.66C (identity theft), s.66E (privacy violation), s.67 (obscene material) |
| Digital Personal Data Protection Act, 2023 | consent, purpose limitation, data minimisation, breach notification, Data Principal rights |
| Indian Penal Code / BNS | unlawful surveillance, voyeurism, criminal intimidation (as applicable) |

Unauthorized access to a computer resource and capturing private data without consent can attract criminal liability. Authorized penetration testing requires documented permission from the asset owner.

---

## 5. Data handling controls in this project

- Device data server-ல் plain files-ஆக சேமிக்கப்படுகிறது → full-disk encryption + restricted folder permissions வைக்கவும்
- `server\data\config.json`-ல் admin token/device key உள்ளது → backup-ல் plain-ஆக வைக்க வேண்டாம்
- Server-ஐ public internet-ல் நிரந்தரமாக திறக்க வேண்டாம்; தேவையான நேரம் மட்டும்
- TLS reverse proxy இல்லாமல் public network-ல் பயன்படுத்த வேண்டாம்
- Lab முடிந்ததும்:
  - `adb uninstall com.zeroagent.lab`
  - `server\data\devices\<id>` folder delete
  - token rotate (`server\data\config.json`-ஐ நீக்கி restart)

---

## 6. இந்த project-ல் வேண்டுமென்றே இல்லாதவை

- Zero-click / one-click remote exploit
- Play Protect / Play Store evasion
- Notification hide, icon hide, root hiding
- Anti-forensics, log wiping
- Credential theft, banking overlay, ransomware
- Self-propagation
- Screen *control* (input injection)

இவை இல்லாததால் இது real-world spyware-க்கு நேரடி substitute அல்ல; consented lab testing-க்கான transparent agent.

---

## 7. Incident / misuse

Device-ஐ இழந்தால் அல்லது token leak ஆனால்:

1. Server-ஐ உடனே stop செய்யவும்.
2. `server\data\config.json`-ஐ delete செய்து புதிய token/key உருவாக்கவும்.
3. Device-ல் app-ஐ uninstall செய்யவும் (அல்லது device-ஐ wipe).
4. சேகரித்த data-ஐ policy-ப்படி delete செய்து, தேவைப்பட்டால் breach notification procedure பின்பற்றவும்.

---

## 8. Operator checklist

- [ ] Target device என் உடைமை அல்லது எழுத்துப்பூர்வ அனுமதி உள்ளது
- [ ] Engagement scope-ல் இந்த capabilities சேர்க்கப்பட்டுள்ளன
- [ ] Device owner-க்கு screen capture + microphone + camera தனித்தனியாக விளக்கப்பட்டுள்ளன
- [ ] Data retention + deletion plan உள்ளது
- [ ] Server LAN-ல் மட்டும் அல்லது TLS பின்னால்
- [ ] Lab முடிந்ததும் uninstall + data delete
