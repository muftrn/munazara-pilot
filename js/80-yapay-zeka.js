// --- YAPAY ZEKA JÜRİSİ (PİLOT) ---
// Ortak konuşma sayaçlarını (maclar/<kategori>/<macId>/konusmaSayaclari) dinler.
// Sayaç başlayınca mikrofondan kayıt alır, bitince sesi (ve varsa kamera karelerini)
// Gemini'ye gönderir; 13 kriterlik sonucu yalnız yapayZeka/<kategori>/<macId>/<sayacId>
// altına yazar. İnsan jürilerin puan kayıtlarına (puanlar/) hiçbir zaman yazmaz.

    const YZ_GORSEL_KRITERLER = [4, 5, 6]; // Jest-mimik, göz teması ve konuşma hızı, materyal
    const YZ_KARE_ARALIGI_MS = 15000;
    const YZ_EN_FAZLA_KARE = 30;
    const YZ_HEDEF_ORNEKLEME = 16000;
    const YZ_EN_KISA_KAYIT_SN = 8;
    const YZ_DENEME_MODELI = '__deneme__';
    const YZ_API = 'https://generativelanguage.googleapis.com';

    const yz = {
        kategori: '', macId: '', mac: null, maclar: new Map(),
        sayacRef: null, sonucRef: null, puanRef: null, sonuclar: {}, insanPuanlari: [],
        mikrofon: null, kamera: null, audioCtx: null, kaynak: null, isleyici: null, sessiz: null,
        seviye: 0, kayit: null, kareTick: null, kontrolTick: null, sunucuFarki: 0,
        isler: [], isleniyor: false, dinliyor: false
    };

    function yzAnahtar() { return localStorage.getItem('yzGeminiKey') || ''; }
    function yzModel() { return localStorage.getItem('yzGeminiModel') || ''; }
    function yzTezHuk() { return localStorage.getItem('yzTezHuk') || localStorage.getItem('yzMunazaraKonusu') || ''; }
    function yzTezMuh() { return localStorage.getItem('yzTezMuh') || ''; }
    function yzKonu() { const h = yzTezHuk(), m = yzTezMuh(); return h || m ? `Hükümet: ${h || '—'} | Muhalefet: ${m || '—'}` : ''; }
    const YZ_OTOMATIK = '__otomatik__';
    function yzSimdi() { return Date.now() + (yz.sunucuFarki || 0); }
    function yzSaniyeMetni(sn) { sn = Math.max(0, Math.round(sn || 0)); return String(Math.floor(sn / 60)).padStart(2, '0') + ':' + String(sn % 60).padStart(2, '0'); }
    function yzOgrAnahtari(ad) { return skorEslesmeAnahtari(String(ad || '').split(' (')[0]); }
    function yzTarafMetni(t) { const s = skorEslesmeAnahtari(t); return s.startsWith('muh') ? 'MUHALEFET' : s.startsWith('h') ? 'HÜKÜMET' : String(t || ''); }

    // ---------- Ekran ----------
    async function renderYapayZekaJuri() {
        if (yz.dinliyor && !confirm('Yapay zeka dinlemesi açık. Ekran yenilenirse dinleme durur ve işlenmemiş kayıtlar kaybolabilir. Devam edilsin mi?')) return;
        yzHepsiniDurdur();
        dinleyicileriTemizle();
        yz.kategori = yz.kategori || secimler.kategori || 'ORTAOKUL';
        const anahtarVar = !!yzAnahtar();
        document.getElementById('app').innerHTML = `
        <div class="card" style="max-width:1100px">
            <h2>🤖 Yapay Zeka Jürisi <span style="font-size:.6em;background:#c0392b;color:#fff;padding:2px 8px;border-radius:6px;vertical-align:middle">PİLOT</span></h2>
            <div class="puanlama-bilgi">Bu ekran mikrofonun bağlı olduğu bilgisayarda açık kalır. Jüri bir öğrencinin <b>konuşma sayacını başlattığında kayıt kendiliğinden başlar</b>, sayaç bitince durur ve konuşma Gemini ile 13 kritere göre puanlanır. Sonuçlar insan jüri puanlarına karışmaz; ayrı tutulur ve aşağıda karşılaştırılır.</div>

            <h3>1 · Gemini ayarı</h3>
            <div style="display:grid;grid-template-columns:1fr auto;gap:8px;align-items:center">
                <input id="yzKey" type="password" autocomplete="off" placeholder="${anahtarVar ? 'Kayıtlı anahtar var — değiştirmek için yenisini yapıştırın' : 'Gemini API anahtarını buraya yapıştırın'}">
                <button class="btn" style="width:auto" onclick="yzAnahtarKaydet()">Kaydet</button>
            </div>
            <div class="sure-hint">Anahtar yalnızca bu bilgisayarın tarayıcısında saklanır; GitHub'a veya veritabanına gönderilmez. <a href="#" onclick="yzAnahtarSil();return false">Anahtarı bu bilgisayardan sil</a></div>
            <div style="display:grid;grid-template-columns:1fr auto;gap:8px;align-items:center;margin-top:8px">
                <select id="yzModelSec" onchange="localStorage.setItem('yzGeminiModel',this.value)"></select>
                <button class="btn" style="width:auto" onclick="yzModelleriGetir()">Modelleri getir</button>
            </div>
            <label class="puanlama-etiket" for="yzTezHuk">Hükümetin savunduğu tez</label>
            <input id="yzTezHuk" value="${htmlEscape(yzTezHuk())}" placeholder="Örn. Teknoloji insanları birbirine yakınlaştırır." onchange="localStorage.setItem('yzTezHuk',this.value.trim())">
            <label class="puanlama-etiket" for="yzTezMuh">Muhalefetin savunduğu tez</label>
            <input id="yzTezMuh" value="${htmlEscape(yzTezMuh())}" placeholder="Örn. Teknoloji insanları birbirinden uzaklaştırır." onchange="localStorage.setItem('yzTezMuh',this.value.trim())">
            <div class="sure-hint">Tezler her maçta değişiyorsa maç başlamadan önce güncelleyin; o andan sonraki konuşmalar yeni tezlerle değerlendirilir.</div>

            <h3>2 · Maç</h3>
            <div class="btn-grid" style="grid-template-columns:1fr 1fr">
                <button class="btn kat-btn ${yz.kategori === 'ORTAOKUL' ? 'btn-active' : ''}" onclick="yzKategoriSec('ORTAOKUL')">ORTAOKUL</button>
                <button class="btn kat-btn ${yz.kategori === 'LİSE' ? 'btn-active' : ''}" onclick="yzKategoriSec('LİSE')">LİSE</button>
            </div>
            <select id="yzMacSec" onchange="yzMacSecildi(this.value)"><option value="">Maçlar yükleniyor…</option></select>

            <h3>3 · Mikrofon ve kamera</h3>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
                <select id="yzMikSec"><option value="">Varsayılan mikrofon</option></select>
                <select id="yzKamSec"><option value="">Kamera kullanma</option></select>
            </div>
            <div class="sure-hint">Kamera seçilmezse görsel kriterler (jest-mimik, göz teması, materyal) puanlanmaz; karşılaştırma kalan 10 kriter üzerinden yapılır.</div>
            <div style="display:flex;gap:8px;align-items:center;margin:8px 0">
                <button id="yzBaslatBtn" class="btn" style="width:auto;background:#15803d" onclick="yzDinlemeyiBaslat()">▶ Dinlemeyi başlat</button>
                <button id="yzDurdurBtn" class="btn" style="width:auto;background:#475569" onclick="yzDinlemeyiDurdur()" disabled>■ Durdur</button>
                <div style="flex:1;height:14px;background:#1e293b;border-radius:7px;overflow:hidden"><div id="yzSeviye" style="height:100%;width:0;background:#22c55e;transition:width .1s"></div></div>
            </div>
            <video id="yzVideo" muted playsinline style="display:none;max-width:240px;border-radius:8px"></video>
            <div id="yzDurum" class="puanlama-bilgi">Dinleme kapalı.</div>
            <details style="margin:6px 0"><summary>Sayaç kullanılmıyorsa: elle kayıt</summary>
                <div style="display:grid;grid-template-columns:2fr 1fr auto auto;gap:6px;margin-top:6px">
                    <input id="yzElleAd" placeholder="Öğrenci adı soyadı">
                    <select id="yzElleTaraf"><option value="huk">Hükümet</option><option value="muh">Muhalefet</option></select>
                    <button class="btn" style="width:auto" onclick="yzElleBaslat()">● Başlat</button>
                    <button class="btn" style="width:auto;background:#475569" onclick="yzKaydiBitir('elle')">■ Bitir</button>
                </div>
            </details>

            <h3>4 · İşlem sırası</h3>
            <div id="yzIsler" class="sure-hint">Henüz kayıt yok.</div>

            <h3>5 · Sonuçlar ve jüri karşılaştırması</h3>
            <div id="yzSonuclar" class="sure-hint">Maç seçin.</div>

            <button class="btn" style="background:#475569;margin-top:12px" onclick="yzCikis()">← Ana Menü</button>
        </div>`;
        yzModelSeceneginiDoldur();
        yzCihazlariListele();
        await yzMaclariYukle();
    }

    function yzCikis() {
        if (yz.dinliyor && !confirm('Dinleme durdurulacak. Devam edilsin mi?')) return;
        yzHepsiniDurdur();
        anaMenu();
    }

    function yzAnahtarKaydet() {
        const v = (document.getElementById('yzKey')?.value || '').trim();
        if (!v) return alert('Önce anahtarı yapıştırın.');
        localStorage.setItem('yzGeminiKey', v);
        document.getElementById('yzKey').value = '';
        document.getElementById('yzKey').placeholder = 'Kayıtlı anahtar var — değiştirmek için yenisini yapıştırın';
        yzModelleriGetir();
    }
    function yzAnahtarSil() {
        localStorage.removeItem('yzGeminiKey');
        const k = document.getElementById('yzKey'); if (k) k.placeholder = 'Gemini API anahtarını buraya yapıştırın';
        alert('Anahtar bu bilgisayardan silindi.');
    }

    function yzModelSeceneginiDoldur(liste) {
        const sel = document.getElementById('yzModelSec'); if (!sel) return;
        const kayitli = yzModel();
        const modeller = liste || (kayitli && kayitli !== YZ_DENEME_MODELI ? [kayitli] : []);
        sel.innerHTML = modeller.map(m => `<option value="${htmlEscape(m)}">${htmlEscape(m)}</option>`).join('') +
            `<option value="${YZ_DENEME_MODELI}">Deneme modu (Gemini'ye gönderilmez, rastgele puan)</option>`;
        if (!modeller.length && !kayitli) sel.insertAdjacentHTML('afterbegin', '<option value="" selected>Önce anahtarı kaydedip “Modelleri getir”e basın</option>');
        if (kayitli) sel.value = kayitli;
        else if (modeller[0]) { sel.value = modeller[0]; localStorage.setItem('yzGeminiModel', modeller[0]); }
    }

    async function yzModelleriGetir() {
        const key = yzAnahtar(); if (!key) return alert('Önce Gemini API anahtarını kaydedin.');
        try {
            const r = await fetch(YZ_API + '/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': key } });
            const j = await r.json();
            if (!r.ok) throw new Error(j?.error?.message || ('HTTP ' + r.status));
            const uygun = (j.models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
                .map(m => String(m.name || '').replace(/^models\//, ''))
                .filter(n => /^gemini-/.test(n) && !/(embedding|tts|image|live|audio-dialog|robotics|computer-use)/i.test(n));
            const surum = n => { const m = n.match(/gemini-(\d+(?:\.\d+)?)/); return m ? parseFloat(m[1]) : 0; };
            const puan = n => surum(n) * 10 + (/pro/.test(n) ? 3 : /flash(?!-lite)/.test(n) ? 2 : 1) - (/preview|exp/.test(n) ? 0.5 : 0);
            uygun.sort((a, b) => puan(b) - puan(a));
            if (!uygun.length) throw new Error('Bu anahtarla kullanılabilir Gemini modeli bulunamadı.');
            if (!uygun.includes(yzModel())) localStorage.setItem('yzGeminiModel', uygun[0]);
            yzModelSeceneginiDoldur(uygun);
        } catch (e) { alert('Modeller alınamadı: ' + (e.message || e) + '\nAnahtarın doğru olduğunu kontrol edin.'); }
    }

    function yzKategoriSec(k) { if (yz.dinliyor) return alert('Önce dinlemeyi durdurun.'); yz.kategori = k; secimler.kategori = k; renderYapayZekaJuri(); }

    async function yzMaclariYukle() {
        const kategori = yz.kategori;
        try {
            const [mSnap, fixture] = await Promise.all([db.ref('maclar/' + kategori).once('value'), puanlamaFiksturMaclariniOku().catch(() => [])]);
            const fromDB = {}; mSnap.forEach(c => { fromDB[c.key] = c.val(); });
            const maclar = new Map();
            for (const f of fixture) {
                if (f.cat !== (kategori === 'LİSE' ? 'lise' : 'ortaokul') || !puanlamaGecerliFiksturMaci(f)) continue;
                const mid = macKimligiOlustur(kategori, f.team1, f.team2);
                maclar.set(mid, { ...puanlamaFiksturMacKaydi(f), ...(fromDB[mid] || {}), id: mid });
            }
            for (const [mid, m] of Object.entries(fromDB)) if (m?.hukOkul && m?.muhOkul && !maclar.has(mid)) maclar.set(mid, { ...m, id: mid });
            yz.maclar = maclar;
            const arr = [...maclar.values()].filter(m => m.hukOkul && m.muhOkul && !m.isPending &&
                !['boş', 'bay'].includes(fiksturIstisnaNorm(m.hukOkul)) && !['boş', 'bay'].includes(fiksturIstisnaNorm(m.muhOkul)))
                .sort((a, b) => (Number(b.fiksturNo) || 0) - (Number(a.fiksturNo) || 0));
            const sel = document.getElementById('yzMacSec'); if (!sel) return;
            sel.innerHTML = `<option value="">Bir maç seçin</option><option value="${YZ_OTOMATIK}">⚡ Otomatik — ${htmlEscape(kategori)} maçlarından sayacı başlayanı takip et</option>` + arr.map(m => `<option value="${htmlEscape(m.id)}">${m.fiksturNo ? '#' + m.fiksturNo + ' · ' : ''}${htmlEscape(m.hukOkul)} — ${htmlEscape(m.muhOkul)}${m.durum === 'kapali' ? ' (kapalı)' : ''}</option>`).join('');
            if (yz.otomatik) { sel.value = YZ_OTOMATIK; yzMacSecildi(YZ_OTOMATIK); }
            else if (yz.macId && maclar.has(yz.macId)) { sel.value = yz.macId; yzMacSecildi(yz.macId); }
        } catch (e) { const sel = document.getElementById('yzMacSec'); if (sel) sel.innerHTML = '<option value="">Maçlar yüklenemedi: ' + htmlEscape(e.message || e) + '</option>'; }
    }

    function yzMacSecildi(mid) {
        if (yz.dinliyor) { alert('Dinleme açıkken maç değiştirilemez. Önce durdurun.'); document.getElementById('yzMacSec').value = yz.otomatik ? YZ_OTOMATIK : yz.macId; return; }
        yz.otomatik = mid === YZ_OTOMATIK;
        yz.macId = yz.otomatik ? '' : mid; yz.mac = yz.maclar.get(yz.macId) || null;
        yzSonucDinleyicileriniKur();
    }
    // Otomatik modda kayıt başlayan maç, sonuç tablosunda gösterilen maç olur.
    function yzTakipMaciniAyarla(macId) {
        if (!macId || macId === yz.macId) return;
        yz.macId = macId; yz.mac = yz.maclar.get(macId) || null;
        yzSonucDinleyicileriniKur();
    }

    async function yzCihazlariListele() {
        try {
            const cihazlar = await navigator.mediaDevices.enumerateDevices();
            const mik = document.getElementById('yzMikSec'), kam = document.getElementById('yzKamSec');
            if (mik) mik.innerHTML = '<option value="">Varsayılan mikrofon</option>' + cihazlar.filter(d => d.kind === 'audioinput' && d.deviceId !== 'default')
                .map((d, i) => `<option value="${htmlEscape(d.deviceId)}">${htmlEscape(d.label || 'Mikrofon ' + (i + 1))}</option>`).join('');
            if (kam) kam.innerHTML = '<option value="">Kamera kullanma</option>' + cihazlar.filter(d => d.kind === 'videoinput')
                .map((d, i) => `<option value="${htmlEscape(d.deviceId)}">${htmlEscape(d.label || 'Kamera ' + (i + 1))}</option>`).join('');
            const sm = localStorage.getItem('yzMikrofon'), sk = localStorage.getItem('yzKamera');
            if (mik && sm && [...mik.options].some(o => o.value === sm)) mik.value = sm;
            if (kam && sk && [...kam.options].some(o => o.value === sk)) kam.value = sk;
        } catch (_) { }
    }

    // ---------- Dinleme ----------
    async function yzDinlemeyiBaslat() {
        if (!yz.macId && !yz.otomatik) return alert('Önce maçı seçin (veya “Otomatik”i seçin).');
        if (!yzModel()) return alert('Önce Gemini anahtarını kaydedip modeli seçin (veya deneme modunu seçin).');
        if (yzModel() !== YZ_DENEME_MODELI && !yzAnahtar()) return alert('Gemini API anahtarı kayıtlı değil.');
        const mikId = document.getElementById('yzMikSec')?.value || '';
        const kamId = document.getElementById('yzKamSec')?.value || '';
        try {
            yz.mikrofon = await navigator.mediaDevices.getUserMedia({
                audio: { deviceId: mikId ? { exact: mikId } : undefined, echoCancellation: false, noiseSuppression: true, autoGainControl: true, channelCount: 1 }
            });
        } catch (e) { return alert('Mikrofon açılamadı: ' + (e.message || e) + '\nTarayıcının mikrofon iznini kontrol edin.'); }
        if (kamId) {
            try {
                yz.kamera = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: kamId }, width: { ideal: 1280 } } });
                const v = document.getElementById('yzVideo'); v.srcObject = yz.kamera; v.style.display = 'block'; await v.play().catch(() => { });
            } catch (e) { alert('Kamera açılamadı, yalnız ses ile devam edilecek: ' + (e.message || e)); yz.kamera = null; }
        }
        localStorage.setItem('yzMikrofon', mikId); localStorage.setItem('yzKamera', kamId);
        yzCihazlariListele();

        yz.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        yz.kaynak = yz.audioCtx.createMediaStreamSource(yz.mikrofon);
        yz.isleyici = yz.audioCtx.createScriptProcessor(4096, 1, 1);
        yz.sessiz = yz.audioCtx.createGain(); yz.sessiz.gain.value = 0;
        yz.isleyici.onaudioprocess = ev => {
            const d = ev.inputBuffer.getChannelData(0);
            let t = 0; for (let i = 0; i < d.length; i += 8) t += d[i] * d[i];
            yz.seviye = Math.sqrt(t / (d.length / 8));
            if (yz.kayit) yz.kayit.parcalar.push(new Float32Array(d));
        };
        yz.kaynak.connect(yz.isleyici); yz.isleyici.connect(yz.sessiz); yz.sessiz.connect(yz.audioCtx.destination);

        try { const off = (await db.ref('.info/serverTimeOffset').once('value')).val(); if (typeof off === 'number') yz.sunucuFarki = off; } catch (_) { }
        yz.dinliyor = true;
        if (yz.otomatik) {
            // Kategorideki bütün maçların sayaçları izlenir; hangi maçta sayaç başlarsa o kaydedilir.
            yz.sayacRef = db.ref(`maclar/${yz.kategori}`);
            yz.sayacRef.on('value', s => {
                const liste = [];
                s.forEach(m => { const ks = m.val()?.konusmaSayaclari || {}; for (const [sid, v] of Object.entries(ks)) liste.push({ macId: m.key, sayacId: sid, v }); });
                yzSayaclariIsle(liste);
            });
        } else {
            const macId = yz.macId;
            yz.sayacRef = db.ref(`maclar/${yz.kategori}/${macId}/konusmaSayaclari`);
            yz.sayacRef.on('value', s => yzSayaclariIsle(Object.entries(s.val() || {}).map(([sid, v]) => ({ macId, sayacId: sid, v }))));
        }
        yz.kontrolTick = setInterval(yzKontrol, 500);
        window.addEventListener('beforeunload', yzSayfadanCikisUyarisi);
        document.getElementById('yzBaslatBtn').disabled = true;
        document.getElementById('yzDurdurBtn').disabled = false;
        document.getElementById('yzMacSec').disabled = true;
    }

    function yzSayfadanCikisUyarisi(e) { if (yz.dinliyor || yz.isler.some(i => !['bitti', 'hata'].includes(i.durum))) { e.preventDefault(); e.returnValue = ''; } }

    function yzDinlemeyiDurdur() {
        if (yz.kayit && !confirm('Şu an bir konuşma kaydediliyor. Kayıt şimdi bitirilip değerlendirmeye gönderilsin mi?')) return;
        if (yz.kayit) yzKaydiBitir('dinleme_durduruldu');
        yzHepsiniDurdur(true);
    }

    function yzHepsiniDurdur(ekranKalsin) {
        if (yz.sayacRef) { try { yz.sayacRef.off(); } catch (_) { } yz.sayacRef = null; }
        if (!ekranKalsin) yzSonucDinleyicileriniKapat();
        clearInterval(yz.kontrolTick); clearInterval(yz.kareTick); yz.kontrolTick = yz.kareTick = null;
        try { yz.kaynak?.disconnect(); yz.isleyici?.disconnect(); yz.sessiz?.disconnect(); } catch (_) { }
        try { yz.audioCtx?.close(); } catch (_) { }
        yz.mikrofon?.getTracks().forEach(t => t.stop()); yz.kamera?.getTracks().forEach(t => t.stop());
        yz.mikrofon = yz.kamera = yz.audioCtx = yz.kaynak = yz.isleyici = yz.sessiz = null;
        yz.kayit = null; yz.dinliyor = false;
        window.removeEventListener('beforeunload', yzSayfadanCikisUyarisi);
        const b = document.getElementById('yzBaslatBtn'), d = document.getElementById('yzDurdurBtn'), m = document.getElementById('yzMacSec'), v = document.getElementById('yzVideo');
        if (b) b.disabled = false; if (d) d.disabled = true; if (m) m.disabled = false; if (v) { v.style.display = 'none'; v.srcObject = null; }
        const s = document.getElementById('yzDurum'); if (s) s.textContent = 'Dinleme kapalı.';
        const sv = document.getElementById('yzSeviye'); if (sv) sv.style.width = '0';
    }

    function yzSayacAktifMi(v) {
        if (!v || v.durum !== 'calisiyor' || !v.baslangicAt) return false;
        const limit = (Number(v.limitSaniye) || 360) * 1000;
        return yzSimdi() - Number(v.baslangicAt) < limit + 3000;
    }

    // liste: [{macId, sayacId, v}] — tek maç modunda bir maçın, otomatik modda kategorinin bütün sayaçları.
    function yzSayaclariIsle(liste) {
        yz.sonSayaclar = new Map(liste.map(x => [x.macId + '|' + x.sayacId, x.v]));
        const k = yz.kayit;
        if (k && k.kaynak === 'sayac') {
            const v = yz.sonSayaclar.get(k.macId + '|' + k.sayacId);
            if (!v || !yzSayacAktifMi(v)) { yzKaydiBitir(v?.bitisNedeni || 'sayac_bitti', v); }
            else if (Number(v.baslangicAt) !== k.sayacBaslangicAt) {
                // Sayaç sıfırlandı: önceki yarım kayıt atılır, konuşma baştan kaydedilir.
                yz.kayit = null; yzIsEkleBilgi(`${v.ogrenci}: sayaç sıfırlandı, kayıt baştan başlatıldı.`);
            }
        }
        if (yz.kayit) return;
        const aktif = liste.filter(x => yzSayacAktifMi(x.v)).sort((a, b) => Number(b.v.baslangicAt) - Number(a.v.baslangicAt))[0];
        if (aktif) yzKayitBaslat({ kaynak: 'sayac', macId: aktif.macId, sayacId: aktif.sayacId, ...aktif.v });
    }

    function yzKontrol() {
        const sv = document.getElementById('yzSeviye'); if (sv) sv.style.width = Math.min(100, Math.round(yz.seviye * 400)) + '%';
        const k = yz.kayit, durum = document.getElementById('yzDurum');
        if (k && k.kaynak === 'sayac') {
            const v = yz.sonSayaclar?.get(k.macId + '|' + k.sayacId);
            if (!yzSayacAktifMi(v)) return yzKaydiBitir('sure_doldu', v);
        }
        if (durum) {
            if (k) {
                const sn = k.parcalar.reduce((t, p) => t + p.length, 0) / (yz.audioCtx?.sampleRate || 48000);
                durum.innerHTML = `<b style="color:#ef4444">● KAYIT</b> ${htmlEscape(k.ogrenci)} · ${htmlEscape(yzTarafMetni(k.taraf))} · ${htmlEscape(k.okul || '')} · ${yzSaniyeMetni(sn)}${k.kismi ? ' <i>(konuşmanın başı kaçırıldı)</i>' : ''}${yz.kamera ? ' · 📷 ' + k.kareler.length + ' kare' : ''}`;
            } else durum.innerHTML = yz.otomatik
                ? `🎧 Dinleniyor (otomatik, ${htmlEscape(yz.kategori)}) — herhangi bir maçta öğrenci sayacı başladığında kayıt otomatik başlar.`
                : '🎧 Dinleniyor — jüri bir öğrencinin sayacını başlattığında kayıt otomatik başlar.';
        }
    }

    function yzKayitBaslat(bilgi) {
        const kismi = bilgi.kaynak === 'sayac' && yzSimdi() - Number(bilgi.baslangicAt) > 5000;
        const macId = bilgi.macId || yz.macId;
        if (yz.otomatik) yzTakipMaciniAyarla(macId);
        yz.kayit = {
            kaynak: bilgi.kaynak, macId, sayacId: bilgi.sayacId, sayacBaslangicAt: Number(bilgi.baslangicAt) || Date.now(),
            ogrenci: String(bilgi.ogrenci || '').split(' (')[0], okul: bilgi.okul || '', taraf: bilgi.taraf || '',
            limitSaniye: Number(bilgi.limitSaniye) || 360, parcalar: [], kareler: [], kismi, basladi: Date.now()
        };
        clearInterval(yz.kareTick);
        if (yz.kamera) { yzKareAl(); yz.kareTick = setInterval(yzKareAl, YZ_KARE_ARALIGI_MS); }
    }

    function yzElleBaslat() {
        if (!yz.dinliyor) return alert('Önce dinlemeyi başlatın.');
        if (yz.kayit) return alert('Zaten bir kayıt sürüyor.');
        if (!yz.macId) return alert('Otomatik modda elle kayıt için önce bir maçta sayaç başlamış olmalı ya da maçı listeden seçin.');
        const ad = (document.getElementById('yzElleAd')?.value || '').trim(); if (!ad) return alert('Öğrenci adını yazın.');
        const t = document.getElementById('yzElleTaraf').value;
        const okul = t === 'huk' ? yz.mac?.hukOkul : yz.mac?.muhOkul;
        yzKayitBaslat({ kaynak: 'elle', sayacId: ortakSureKimligi(okul || '', ad), ogrenci: ad, okul, taraf: t === 'huk' ? 'HÜKÜMET' : 'MUHALEFET', baslangicAt: yzSimdi(), limitSaniye: 600 });
    }

    function yzKareAl() {
        const v = document.getElementById('yzVideo'), k = yz.kayit;
        if (!v || !k || !v.videoWidth) return;
        const w = 640, h = Math.round(v.videoHeight * w / v.videoWidth);
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        c.getContext('2d').drawImage(v, 0, 0, w, h);
        k.kareler.push(c.toDataURL('image/jpeg', 0.6).split(',')[1]);
    }

    function yzKaydiBitir(neden, sayacVerisi) {
        const k = yz.kayit; if (!k) return;
        yz.kayit = null; clearInterval(yz.kareTick); yz.kareTick = null;
        const oran = yz.audioCtx?.sampleRate || 48000;
        const ornek = k.parcalar.reduce((t, p) => t + p.length, 0);
        const sn = ornek / oran;
        if (sn < YZ_EN_KISA_KAYIT_SN) return yzIsEkleBilgi(`${k.ogrenci}: kayıt ${Math.round(sn)} sn sürdü, değerlendirme için çok kısa — atlandı.`);
        const wav = yzWavOlustur(k.parcalar, oran, YZ_HEDEF_ORNEKLEME);
        let kareler = k.kareler;
        if (kareler.length > YZ_EN_FAZLA_KARE) { const adim = kareler.length / YZ_EN_FAZLA_KARE; kareler = Array.from({ length: YZ_EN_FAZLA_KARE }, (_, i) => kareler[Math.floor(i * adim)]); }
        const is = {
            id: k.sayacId + '_' + k.sayacBaslangicAt, kategori: yz.kategori, macId: k.macId, mac: yz.maclar.get(k.macId) || yz.mac,
            tezHuk: yzTezHuk(), tezMuh: yzTezMuh(),
            ogrenci: k.ogrenci, okul: k.okul, taraf: k.taraf, sayacId: k.sayacId, sayacBaslangicAt: k.sayacBaslangicAt,
            kaynak: k.kaynak, kismi: k.kismi, bitisNedeni: neden, kayitSaniye: Math.round(sn),
            konusmaSaniye: Number(sayacVerisi?.sureSaniye) || Math.round(sn), limitSaniye: k.limitSaniye,
            wav, kareler, durum: 'sirada', deneme: 0, mesaj: ''
        };
        yz.isler.unshift(is);
        yzIsleriGoster();
        yzKuyruguIsle();
    }

    // 16 bit, mono WAV; mikrofon örnekleme hızından hedef hıza ortalama alarak düşürür.
    function yzWavOlustur(parcalar, kaynakOran, hedefOran) {
        const toplam = parcalar.reduce((t, p) => t + p.length, 0);
        const birlesik = new Float32Array(toplam); let o = 0; for (const p of parcalar) { birlesik.set(p, o); o += p.length; }
        const oran = kaynakOran / hedefOran, n = Math.floor(toplam / oran);
        const buf = new ArrayBuffer(44 + n * 2), dv = new DataView(buf);
        const yaz = (ofs, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(ofs + i, s.charCodeAt(i)); };
        yaz(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); yaz(8, 'WAVE'); yaz(12, 'fmt ');
        dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
        dv.setUint32(24, hedefOran, true); dv.setUint32(28, hedefOran * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
        yaz(36, 'data'); dv.setUint32(40, n * 2, true);
        for (let i = 0; i < n; i++) {
            const bas = Math.floor(i * oran), son = Math.min(toplam, Math.floor((i + 1) * oran));
            let t = 0; for (let j = bas; j < son; j++) t += birlesik[j];
            const v = Math.max(-1, Math.min(1, t / Math.max(1, son - bas)));
            dv.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true);
        }
        return new Blob([buf], { type: 'audio/wav' });
    }

    // ---------- İşlem sırası ----------
    function yzIsEkleBilgi(metin) { yz.isler.unshift({ id: 'b' + Date.now(), bilgi: true, durum: 'bitti', mesaj: metin }); yzIsleriGoster(); }

    function yzIsleriGoster() {
        const el = document.getElementById('yzIsler'); if (!el) return;
        if (!yz.isler.length) { el.textContent = 'Henüz kayıt yok.'; return; }
        const renk = { sirada: '#94a3b8', yukleniyor: '#38bdf8', degerlendiriliyor: '#38bdf8', kaydediliyor: '#38bdf8', bitti: '#22c55e', hata: '#ef4444' };
        const ad = { sirada: 'Sırada', yukleniyor: 'Ses yükleniyor', degerlendiriliyor: 'Gemini değerlendiriyor', kaydediliyor: 'Kaydediliyor', bitti: 'Tamamlandı', hata: 'Hata' };
        el.innerHTML = yz.isler.slice(0, 30).map((is, i) => is.bilgi
            ? `<div style="padding:4px 0;color:#94a3b8">ℹ ${htmlEscape(is.mesaj)}</div>`
            : `<div style="padding:6px 0;border-bottom:1px solid #334155">
                <b style="color:${renk[is.durum]}">${ad[is.durum]}</b> · ${htmlEscape(is.ogrenci)} (${htmlEscape(yzTarafMetni(is.taraf))}) · ${yzSaniyeMetni(is.kayitSaniye)}${is.kismi ? ' · başı eksik' : ''}${is.kareler?.length ? ' · ' + is.kareler.length + ' kare' : ''}
                ${is.mesaj ? `<div style="color:${is.durum === 'hata' ? '#fca5a5' : '#94a3b8'}">${htmlEscape(is.mesaj)}</div>` : ''}
                <div style="margin-top:4px">${is.durum === 'hata' ? `<button class="btn" style="width:auto;padding:4px 10px" onclick="yzTekrarDene(${i})">↻ Tekrar dene</button> ` : ''}${is.wav ? `<button class="btn" style="width:auto;padding:4px 10px;background:#475569" onclick="yzWavIndir(${i})">⬇ Ses kaydını indir</button>` : ''}</div>
            </div>`).join('');
    }

    function yzWavIndir(i) {
        const is = yz.isler[i]; if (!is?.wav) return;
        const a = document.createElement('a'); a.href = URL.createObjectURL(is.wav);
        a.download = `yz_${is.ogrenci.replace(/\s+/g, '_')}_${new Date(is.sayacBaslangicAt).toISOString().slice(0, 16).replace(/[:T]/g, '-')}.wav`;
        a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }
    function yzTekrarDene(i) { const is = yz.isler[i]; if (!is) return; is.durum = 'sirada'; is.mesaj = ''; yzIsleriGoster(); yzKuyruguIsle(); }

    async function yzKuyruguIsle() {
        if (yz.isleniyor) return;
        yz.isleniyor = true;
        try {
            let is;
            while ((is = [...yz.isler].reverse().find(x => !x.bilgi && x.durum === 'sirada'))) {
                try { await yzIsiYap(is); }
                catch (e) {
                    is.deneme++;
                    const mesaj = String(e?.message || e);
                    if (is.deneme < 3 && !/API key|permission|PERMISSION|invalid/i.test(mesaj)) {
                        is.durum = 'sirada'; is.mesaj = `Deneme ${is.deneme} başarısız (${mesaj}); ${is.deneme * 10} sn sonra yeniden denenecek.`;
                        yzIsleriGoster(); await new Promise(r => setTimeout(r, is.deneme * 10000));
                    } else { is.durum = 'hata'; is.mesaj = mesaj + ' — Ses kaydı bu sayfada duruyor; “Tekrar dene” veya “Ses kaydını indir” kullanılabilir.'; yzIsleriGoster(); }
                }
            }
        } finally { yz.isleniyor = false; }
    }

    async function yzIsiYap(is) {
        const model = yzModel();
        let sonuc;
        if (model === YZ_DENEME_MODELI) {
            is.durum = 'degerlendiriliyor'; yzIsleriGoster();
            await new Promise(r => setTimeout(r, 1500));
            sonuc = yzDenemeSonucu(is);
        } else {
            const key = yzAnahtar(); if (!key) throw new Error('Gemini API anahtarı kayıtlı değil.');
            is.durum = 'yukleniyor'; yzIsleriGoster();
            let sesParcasi;
            try {
                const dosya = await yzDosyaYukle(is.wav, key, `${is.ogrenci} ${is.sayacBaslangicAt}`);
                sesParcasi = { file_data: { mime_type: 'audio/wav', file_uri: dosya.uri } };
            } catch (e) {
                if (is.wav.size > 14 * 1024 * 1024) throw new Error('Ses dosyası Gemini’ye yüklenemedi: ' + (e.message || e));
                sesParcasi = { inline_data: { mime_type: 'audio/wav', data: await yzBase64(is.wav) } };
            }
            is.durum = 'degerlendiriliyor'; yzIsleriGoster();
            sonuc = await yzGeminiDegerlendir(is, sesParcasi, key, model);
        }
        is.durum = 'kaydediliyor'; yzIsleriGoster();
        await yzSonucuKaydet(is, sonuc, model);
        is.durum = 'bitti'; is.mesaj = `Toplam ${sonuc.toplam}/${sonuc.maksimum} (${sonuc.degerlendirilen.length} kriter).`;
        yzIsleriGoster();
    }

    function yzBase64(blob) { return new Promise((ok, red) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = red; r.readAsDataURL(blob); }); }

    async function yzDosyaYukle(blob, key, ad) {
        const bas = await fetch(YZ_API + '/upload/v1beta/files', {
            method: 'POST',
            headers: {
                'x-goog-api-key': key, 'X-Goog-Upload-Protocol': 'resumable', 'X-Goog-Upload-Command': 'start',
                'X-Goog-Upload-Header-Content-Length': String(blob.size), 'X-Goog-Upload-Header-Content-Type': 'audio/wav', 'Content-Type': 'application/json'
            },
            body: JSON.stringify({ file: { display_name: ('munazara ' + ad).slice(0, 120) } })
        });
        if (!bas.ok) throw new Error('Yükleme başlatılamadı (HTTP ' + bas.status + ')');
        const url = bas.headers.get('x-goog-upload-url'); if (!url) throw new Error('Yükleme adresi alınamadı');
        const yuk = await fetch(url, { method: 'POST', headers: { 'X-Goog-Upload-Offset': '0', 'X-Goog-Upload-Command': 'upload, finalize' }, body: blob });
        const j = await yuk.json(); if (!yuk.ok || !j?.file?.uri) throw new Error(j?.error?.message || 'Yükleme tamamlanamadı');
        let dosya = j.file;
        for (let i = 0; i < 30 && dosya.state && dosya.state !== 'ACTIVE'; i++) {
            if (dosya.state === 'FAILED') throw new Error('Gemini ses dosyasını işleyemedi');
            await new Promise(r => setTimeout(r, 2000));
            const g = await fetch(YZ_API + '/v1beta/' + dosya.name, { headers: { 'x-goog-api-key': key } });
            if (g.ok) dosya = await g.json();
        }
        return dosya;
    }

    function yzIstem(is, kameraVar) {
        const tarafAd = yzTarafMetni(is.taraf);
        const mac = is.mac || {};
        const kriterSatirlari = krit.map((k, i) => `${i + 1}. ${k.t} (1-${k.m} puan)${YZ_GORSEL_KRITERLER.includes(i) ? ' [GÖRSEL]' : ''}`).join('\n');
        return `Sen Millî Eğitim Bakanlığı okullar arası münazara turnuvasında deneyimli, tarafsız bir jüri üyesisin. Aşağıdaki ses kaydı tek bir öğrencinin konuşmasıdır.

Kategori: ${is.kategori === 'LİSE' ? 'Lise' : 'Ortaokul'} (öğrencinin yaşına uygun beklenti düzeyi kullan)
Münazara iki tezlidir:
- Hükümet tarafının savunduğu tez: ${is.tezHuk || 'Belirtilmedi; konuşmalardan çıkar.'}
- Muhalefet tarafının savunduğu tez: ${is.tezMuh || (is.tezHuk ? 'Hükümet tezinin karşıtı' : 'Belirtilmedi; konuşmalardan çıkar.')}
Maç: ${mac.hukOkul || '?'} (Hükümet) — ${mac.muhOkul || '?'} (Muhalefet)
Konuşan öğrenci: ${is.ogrenci} · ${is.okul || ''} · Taraf: ${tarafAd}
Bu öğrencinin savunması gereken tez: ${tarafAd === 'MUHALEFET' ? (is.tezMuh || 'Muhalefet tezi') : (is.tezHuk || 'Hükümet tezi')}
Konuşma süresi sınırı: ${Math.round((is.limitSaniye || 360) / 60)} dakika · Kayıt uzunluğu: ${yzSaniyeMetni(is.kayitSaniye)}${is.kismi ? ' (kayıt konuşmanın başından sonra başladı; baş kısmı eksik)' : ''}
${kameraVar ? `Konuşma boyunca yaklaşık ${YZ_KARE_ARALIGI_MS / 1000} saniyede bir çekilmiş ${is.kareler.length} kamera karesi de eklendi.` : 'Kamera görüntüsü YOK.'}

Değerlendirme kriterleri:
${kriterSatirlari}

Kurallar:
- Her kriter için yalnızca belirtilen aralıkta TAM SAYI puan ver. Puanları şişirme; ortalama bir performans aralığın ortasındadır, en yüksek puan gerçekten üstün performansa verilir.
- Kayıtta başkalarının (moderatör, jüri, seyirci) sesleri olabilir; yalnızca ${is.ogrenci} adlı öğrencinin konuşmasını değerlendir.
- ${kameraVar ? '[GÖRSEL] kriterleri kamera karelerinden ve sesten değerlendir. Karelerde öğrenci açıkça görünmüyorsa o kriter için puan null olsun.' : '[GÖRSEL] işaretli kriterler (5, 6, 7) için puan MUTLAKA null olsun; görüntü olmadan bunları tahmin etme.'}
- Argüman kriterlerinde öğrencinin KENDİ tarafının tezini ne kadar iyi savunduğunu değerlendir; konudan sapma veya karşı tezi savunma puanı düşürür. Tezin kendisine katılıp katılmaman puanı etkilemesin.
- "Karşıt Görüşe Cevap Verebilme" için öğrencinin karşı tarafın tezine ve argümanlarına değinip değinmediğine bak; hiç değinmiyorsa düşük puan ver.
- "Konuşma Süresini Etkin Kullanabiliyor mu?" için kayıt uzunluğunu süre sınırıyla karşılaştır.
- Ses anlaşılamıyorsa veya kayıtta konuşma yoksa ilgili kriterleri null bırak ve sesKalitesi alanını "zayif" yap.
- Her kriter için gerekçe, konuşmadan somut bir kanıt içeren kısa bir Türkçe cümle olsun.
- transkript alanına öğrencinin konuşmasının Türkçe dökümünü yaz.`;
    }

    async function yzGeminiDegerlendir(is, sesParcasi, key, model) {
        const kameraVar = is.kareler.length > 0;
        const parts = [{ text: yzIstem(is, kameraVar) }, sesParcasi, ...is.kareler.map(d => ({ inline_data: { mime_type: 'image/jpeg', data: d } }))];
        const sema = {
            type: 'OBJECT',
            properties: {
                transkript: { type: 'STRING' },
                kriterler: {
                    type: 'ARRAY', items: {
                        type: 'OBJECT',
                        properties: { no: { type: 'INTEGER' }, puan: { type: 'INTEGER', nullable: true }, gerekce: { type: 'STRING' } },
                        required: ['no', 'puan', 'gerekce']
                    }
                },
                genelYorum: { type: 'STRING' },
                sesKalitesi: { type: 'STRING', enum: ['iyi', 'orta', 'zayif'] }
            },
            required: ['transkript', 'kriterler', 'genelYorum', 'sesKalitesi']
        };
        const r = await fetch(`${YZ_API}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
            method: 'POST', headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
            body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { responseMimeType: 'application/json', responseSchema: sema, temperature: 0.2 } })
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error('Gemini hatası: ' + (j?.error?.message || ('HTTP ' + r.status)));
        const metin = (j?.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
        if (!metin) throw new Error('Gemini boş yanıt döndürdü' + (j?.candidates?.[0]?.finishReason ? ' (' + j.candidates[0].finishReason + ')' : ''));
        let ham; try { ham = JSON.parse(metin); } catch (_) { throw new Error('Gemini yanıtı okunamadı'); }
        return yzSonucuDogrula(ham, kameraVar);
    }

    function yzSonucuDogrula(ham, kameraVar) {
        const puanlar = {}, gerekceler = {}, uyarilar = [];
        for (const k of ham.kriterler || []) {
            const i = Number(k.no) - 1; if (!(i >= 0 && i < krit.length)) continue;
            gerekceler[i] = String(k.gerekce || '').slice(0, 600);
            if (k.puan === null || k.puan === undefined) continue;
            if (!kameraVar && YZ_GORSEL_KRITERLER.includes(i)) continue;
            let p = Math.round(Number(k.puan));
            if (!Number.isFinite(p)) continue;
            if (p < 1 || p > krit[i].m) { uyarilar.push(`${i + 1}. kriter ${p} → aralığa çekildi`); p = Math.max(1, Math.min(krit[i].m, p)); }
            puanlar[i] = p;
        }
        const degerlendirilen = Object.keys(puanlar).map(Number).sort((a, b) => a - b);
        if (degerlendirilen.length < 5) throw new Error('Gemini yeterli sayıda kriteri puanlamadı (' + degerlendirilen.length + '/13). Ses kaydını kontrol edin.');
        return {
            puanlar, gerekceler, degerlendirilen, uyarilar,
            toplam: degerlendirilen.reduce((t, i) => t + puanlar[i], 0),
            maksimum: degerlendirilen.reduce((t, i) => t + krit[i].m, 0),
            transkript: String(ham.transkript || '').slice(0, 20000),
            genelYorum: String(ham.genelYorum || '').slice(0, 2000),
            sesKalitesi: String(ham.sesKalitesi || '')
        };
    }

    function yzDenemeSonucu(is) {
        const kameraVar = is.kareler.length > 0, ham = { kriterler: [], transkript: '(Deneme modu — ses Gemini’ye gönderilmedi.)', genelYorum: 'Deneme modu: puanlar rastgeledir, gerçek değerlendirme değildir.', sesKalitesi: 'orta' };
        krit.forEach((k, i) => ham.kriterler.push({ no: i + 1, puan: (!kameraVar && YZ_GORSEL_KRITERLER.includes(i)) ? null : 1 + Math.floor(Math.random() * k.m), gerekce: 'Deneme modu.' }));
        return yzSonucuDogrula(ham, kameraVar);
    }

    async function yzSonucuKaydet(is, s, model) {
        const ref = db.ref(`yapayZeka/${is.kategori}/${is.macId}/${is.sayacId}`);
        const kayit = {
            ogrenci: is.ogrenci, okul: is.okul || '', taraf: yzTarafMetni(is.taraf), kategori: is.kategori, macId: is.macId,
            macEtiketi: is.mac?.etiket || ((is.mac?.hukOkul || '') + ' VS ' + (is.mac?.muhOkul || '')),
            puanlar: Object.fromEntries(Object.entries(s.puanlar).map(([k, v]) => [String(k), v])),
            gerekceler: Object.fromEntries(Object.entries(s.gerekceler).map(([k, v]) => [String(k), v])),
            degerlendirilenKriterler: s.degerlendirilen, toplam: s.toplam, maksimum: s.maksimum,
            transkript: s.transkript, genelYorum: s.genelYorum, sesKalitesi: s.sesKalitesi, uyarilar: s.uyarilar,
            model, deneme: model === YZ_DENEME_MODELI, kareSayisi: is.kareler.length, kayitSaniye: is.kayitSaniye,
            konusmaSaniye: is.konusmaSaniye, kismiKayit: !!is.kismi, kaynak: is.kaynak, bitisNedeni: is.bitisNedeni || '',
            sayacBaslangicAt: is.sayacBaslangicAt, tezHuk: is.tezHuk || '', tezMuh: is.tezMuh || '', clientId: getClientId(),
            createdAt: firebase.database.ServerValue.TIMESTAMP, version: 1
        };
        await ref.set(kayit);
        const geri = (await ref.once('value')).val();
        if (!geri || geri.toplam !== s.toplam || geri.sayacBaslangicAt !== is.sayacBaslangicAt) throw new Error('Kayıt veritabanından geri okunamadı');
    }

    // ---------- Sonuçlar ve karşılaştırma ----------
    function yzSonucDinleyicileriniKapat() {
        [yz.sonucRef, yz.puanRef].forEach(r => { try { r?.off(); } catch (_) { } });
        yz.sonucRef = yz.puanRef = null;
    }
    function yzSonucDinleyicileriniKur() {
        yzSonucDinleyicileriniKapat();
        yz.sonuclar = {}; yz.insanPuanlari = [];
        if (!yz.macId) { yzSonuclariGoster(); return; }
        yz.sonucRef = db.ref(`yapayZeka/${yz.kategori}/${yz.macId}`);
        yz.sonucRef.on('value', s => { yz.sonuclar = s.val() || {}; yzSonuclariGoster(); });
        yz.puanRef = db.ref('puanlar/' + yz.kategori);
        yz.puanRef.on('value', s => {
            yz.insanPuanlari = snapshotKayitlariniTekillestir(s).filter(v => v.macId === yz.macId);
            yzSonuclariGoster();
        });
    }

    function yzSonuclariGoster() {
        const el = document.getElementById('yzSonuclar'); if (!el) return;
        const kayitlar = Object.entries(yz.sonuclar || {}).map(([id, v]) => ({ id, ...v }));
        if (!yz.macId) { el.textContent = 'Maç seçin.'; return; }
        if (!kayitlar.length) { el.textContent = 'Bu maç için henüz yapay zeka değerlendirmesi yok.'; return; }
        const taraflar = { 'HÜKÜMET': { yz: 0, yzMax: 0, juri: 0, juriVar: false }, 'MUHALEFET': { yz: 0, yzMax: 0, juri: 0, juriVar: false } };
        const satirlar = kayitlar.sort((a, b) => (a.taraf || '').localeCompare(b.taraf || '') || (a.sayacBaslangicAt || 0) - (b.sayacBaslangicAt || 0)).map(k => {
            const idx = (k.degerlendirilenKriterler || []).map(Number);
            const insan = yz.insanPuanlari.filter(v => yzOgrAnahtari(v.secim?.ogr) === yzOgrAnahtari(k.ogrenci) &&
                (!k.okul || skorEslesmeAnahtari(v.secim?.okul) === skorEslesmeAnahtari(k.okul)));
            const insanToplamlar = insan.map(v => idx.reduce((t, i) => t + (Number(v.puanlar?.[i] ?? v.puanlar?.[String(i)]) || 0), 0));
            const ort = insanToplamlar.length ? insanToplamlar.reduce((a, b) => a + b, 0) / insanToplamlar.length : null;
            const t = taraflar[yzTarafMetni(k.taraf)];
            if (t) { t.yz += Number(k.toplam) || 0; t.yzMax += Number(k.maksimum) || 0; if (ort !== null) { t.juri += ort; t.juriVar = true; } }
            const fark = ort === null ? null : (Number(k.toplam) || 0) - ort;
            const detay = krit.map((kr, i) => {
                const p = k.puanlar?.[i] ?? k.puanlar?.[String(i)];
                const ip = insan.map(v => v.puanlar?.[i] ?? v.puanlar?.[String(i)]).filter(x => x !== undefined && x !== null && x !== '');
                return `<tr><td>${i + 1}. ${htmlEscape(kr.t)}</td><td style="text-align:center">${p === undefined ? '—' : p}/${kr.m}</td><td style="text-align:center">${ip.length ? ip.join(' · ') : '—'}</td><td>${htmlEscape(k.gerekceler?.[i] ?? k.gerekceler?.[String(i)] ?? '')}</td></tr>`;
            }).join('');
            return `<tr>
                <td>${htmlEscape(k.ogrenci)}${k.deneme ? ' <b style="color:#f59e0b">DENEME</b>' : ''}${k.kismiKayit ? ' <i title="Kayıt konuşmanın başından sonra başladı">(başı eksik)</i>' : ''}</td>
                <td>${htmlEscape(k.taraf || '')}</td>
                <td style="text-align:center"><b>${k.toplam}</b>/${k.maksimum} <span class="sure-hint">(${idx.length} kr.)</span></td>
                <td style="text-align:center">${ort === null ? '—' : ort.toFixed(1)} <span class="sure-hint">(${insan.length} jüri)</span></td>
                <td style="text-align:center;color:${fark === null ? 'inherit' : Math.abs(fark) <= 5 ? '#22c55e' : Math.abs(fark) <= 12 ? '#f59e0b' : '#ef4444'}">${fark === null ? '—' : (fark > 0 ? '+' : '') + fark.toFixed(1)}</td>
            </tr>
            <tr><td colspan="5"><details><summary>Kriter ayrıntısı, gerekçeler ve döküm</summary>
                <table style="width:100%;font-size:.85em"><tr><th>Kriter</th><th>YZ</th><th>Jüriler</th><th>YZ gerekçesi</th></tr>${detay}</table>
                <p><b>Genel yorum:</b> ${htmlEscape(k.genelYorum || '')}</p>
                <p class="sure-hint">Model: ${htmlEscape(k.model || '')} · ses kalitesi: ${htmlEscape(k.sesKalitesi || '')} · kayıt ${yzSaniyeMetni(k.kayitSaniye)} · ${k.kareSayisi || 0} kamera karesi${(k.uyarilar || []).length ? ' · uyarı: ' + htmlEscape(k.uyarilar.join('; ')) : ''}</p>
                <details><summary>Konuşma dökümü</summary><div style="white-space:pre-wrap;font-size:.85em">${htmlEscape(k.transkript || '')}</div></details>
            </details></td></tr>`;
        }).join('');
        const h = taraflar['HÜKÜMET'], m = taraflar['MUHALEFET'];
        const onde = (a, b) => a === b ? 'Eşit' : a > b ? 'Hükümet önde' : 'Muhalefet önde';
        el.innerHTML = `
            <div class="puanlama-bilgi">
                <b>Yapay zekâ:</b> Hükümet ${h.yz} · Muhalefet ${m.yz} → <b>${onde(h.yz, m.yz)}</b>
                ${h.juriVar && m.juriVar ? `<br><b>İnsan jüri ortalaması (aynı kriterler):</b> Hükümet ${h.juri.toFixed(1)} · Muhalefet ${m.juri.toFixed(1)} → <b>${onde(Math.round(h.juri * 10), Math.round(m.juri * 10))}</b>` : '<br>İnsan jüri puanları geldikçe karşılaştırma burada görünecek.'}
                <div class="sure-hint">Karşılaştırma yalnız yapay zekânın puanladığı kriterler üzerinden yapılır. Takım toplamları yalnız değerlendirilen öğrencileri içerir. Bu sonuçlar resmî sonuca etki etmez.</div>
            </div>
            <table style="width:100%"><tr><th>Öğrenci</th><th>Taraf</th><th>Yapay zekâ</th><th>Jüri ort.</th><th>Fark</th></tr>${satirlar}</table>`;
    }
