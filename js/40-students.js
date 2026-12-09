// --- ÖĞRENCİ YÖNETİMİ & EXCEL/CSV ---
    function renderOgrenci() {
        dinleyicileriTemizle();
        document.getElementById('app').innerHTML = `
            <main class="page-shell students-page">
                <header class="page-head-bar">
                    <div>
                        <div class="home-eyebrow">KATILIMCI YÖNETİMİ</div>
                        <h1>Okul ve Öğrenci Listeleri</h1>
                        <p>Okul kadrolarını ekleyin, düzenleyin veya Excel/CSV dosyasından toplu aktarın.</p>
                    </div>
                    <div class="page-head-actions">
                        <div class="seg-tabs" role="group" aria-label="Kategori seçimi">
                            <button class="seg-tab ${secimler.kategori==='ORTAOKUL'?'is-active':''}" onclick="katSec(this, 'ORTAOKUL', 'ogrenci')">ORTAOKUL</button>
                            <button class="seg-tab ${secimler.kategori==='LİSE'?'is-active':''}" onclick="katSec(this, 'LİSE', 'ogrenci')">LİSE</button>
                        </div>
                        <button class="btn-pill-action" onclick="renderYoneticiOgrenciEsleme()">🔗 Öğrenci Eşleştirmeleri</button>
                    </div>
                </header>

                <div class="student-import-grid">
                    <section class="panel-card">
                        <div class="panel-card-head">
                            <span class="panel-icon">👤</span>
                            <div><h2>Tekil Öğrenci Ekle</h2><small>Mevcut bir okula veya yeni okula hızlı kayıt</small></div>
                        </div>
                        <label class="field-label" for="okulAd">Okul Adı</label>
                        <input type="text" id="okulAd" list="mevcutOkulOnerileri" placeholder="Okul adını yazın veya listeden seçin">
                        <datalist id="mevcutOkulOnerileri"></datalist>
                        <label class="field-label" for="ogrAd">Öğrenci Ad Soyad</label>
                        <input type="text" id="ogrAd" placeholder="Örn. Ahmet Yılmaz">
                        <button class="btn btn-primary-solid" onclick="ogrenciKaydet()">＋ Öğrenciyi Kaydet</button>
                    </section>

                    <section class="panel-card">
                        <div class="panel-card-head">
                            <span class="panel-icon is-green">📁</span>
                            <div><h2>Toplu Excel / CSV Yükle</h2><small>Aktif kategori: <b>${htmlEscape(secimler.kategori)}</b> · Sütunlar: Okul Adı, Öğrenci Ad Soyad</small></div>
                        </div>
                        <div class="file-upload-box">
                            <input type="file" id="excelDosya" accept=".xlsx, .xls, .csv">
                            <small>Var olan öğrenciler ve sıraları korunur, yalnızca yeni kayıtlar eklenir.</small>
                        </div>
                        <button class="btn btn-success-solid" onclick="excelTopluYukle()">⬆ Dosyayı İşle ve Kaydet</button>
                    </section>
                </div>

                <section class="student-directory-panel">
                    <div class="directory-toolbar">
                        <div class="directory-title">
                            <h2>Kayıtlı Okullar</h2>
                            <span id="okulOzetRozet" class="count-pill">Yükleniyor…</span>
                        </div>
                        <input type="search" id="okulAramaInput" class="directory-search" placeholder="Okul adı ara..." oninput="okulListesiniFiltrele()" aria-label="Okul ara">
                    </div>
                    <div id="okulListesi"></div>
                </section>

                <footer class="page-footer-bar">
                    <button class="btn-secondary-inline" onclick="renderYoneticiMenu()">← Yönetici Paneli</button>
                    <button class="btn-secondary-inline" onclick="anaMenu()">← Ana Menü</button>
                </footer>
            </main>`;
        okulListesiniYenile();
    }

    function turkceMetinDuzelt(deger) {
        let s=String(deger??'').replace(/^\uFEFF/,'').replace(/\u00A0/g,' ').normalize('NFC').trim();
        const bozukKarakterler={'Ã§':'ç','Ã‡':'Ç','ÄŸ':'ğ','Äž':'Ğ','Ä±':'ı','Ä°':'İ','Ã¶':'ö','Ã–':'Ö','ÅŸ':'ş','Åž':'Ş','Ã¼':'ü','Ãœ':'Ü','â€™':'’','â€œ':'“','â€':'”','â€“':'–','â€”':'—','Â':'','ï»¿':''};
        for(const [bozuk,dogru] of Object.entries(bozukKarakterler)) s=s.split(bozuk).join(dogru);
        return s.normalize('NFC').trim();
    }

    function csvBufferCoz(buffer) {
        const bytes=new Uint8Array(buffer);
        if(bytes.length>=3&&bytes[0]===0xEF&&bytes[1]===0xBB&&bytes[2]===0xBF)return{text:new TextDecoder('utf-8').decode(bytes),encoding:'UTF-8 BOM'};
        if(bytes.length>=2&&bytes[0]===0xFF&&bytes[1]===0xFE)return{text:new TextDecoder('utf-16le').decode(bytes),encoding:'UTF-16 LE'};
        if(bytes.length>=2&&bytes[0]===0xFE&&bytes[1]===0xFF)return{text:new TextDecoder('utf-16be').decode(bytes),encoding:'UTF-16 BE'};
        try{return{text:new TextDecoder('utf-8',{fatal:true}).decode(bytes),encoding:'UTF-8'};}catch(_){try{return{text:new TextDecoder('windows-1254').decode(bytes),encoding:'Windows-1254'};}catch(_){return{text:new TextDecoder('iso-8859-9').decode(bytes),encoding:'ISO-8859-9'};}}
    }

    function firebaseKeyTemizle(isim) { return turkceMetinDuzelt(isim).replace(/[\.\#\$\/\[\]]/g,'').trim(); }


    async function excelTopluYukle() {
        const fileInput=document.getElementById('excelDosya');
        if(!fileInput?.files.length)return alert('Önce Excel veya CSV dosyası seçin.');
        const file=fileInput.files[0],kategori=secimler.kategori;
        try{
            const buffer=await file.arrayBuffer(),ext=(file.name||'').toLocaleLowerCase('tr-TR');
            let workbook,encoding='';
            if(ext.endsWith('.csv')){const parsed=csvBufferCoz(buffer);encoding=parsed.encoding;workbook=XLSX.read(parsed.text,{type:'string',raw:false});}
            else workbook=XLSX.read(buffer,{type:'array',cellText:true,cellDates:true});
            if(!workbook.SheetNames?.length)throw new Error('Çalışma sayfası bulunamadı.');
            const rows=XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]],{header:1,raw:false,defval:''});
            const prepared=[],seen=new Set();let inFileDuplicates=0,invalid=0;
            const norm=x=>turkceMetinDuzelt(x).replace(/\s+/g,' ').toLocaleLowerCase('tr-TR');
            for(let i=1;i<rows.length;i++){
                const row=rows[i];if(!row?.length)continue;
                const raw=turkceMetinDuzelt(row[0]),student=turkceBasHarfleriBuyut(turkceMetinDuzelt(row[1])),school=firebaseKeyTemizle(turkceBasHarfleriBuyut(raw));
                if(!school||!student||norm(raw)==='okul adı'){if(raw||student)invalid++;continue;}
                const key=norm(school)+'|'+norm(student);
                if(seen.has(key)){inFileDuplicates++;continue;}
                seen.add(key);prepared.push({school,student});
            }
            if(!prepared.length)return alert('Eklenecek geçerli yeni öğrenci bulunamadı.');
            let inserted=0,already=0;
            const dbRef=db.ref('okullar/'+kategori);
            // Bütün dosya tek transaction ile kaydedilir: eşzamanlı iki aktarım mükerrer oluşturamaz.
            const res=await dbRef.transaction(cur=>{
                const data=cur||{};
                let insertedLocal=0,alreadyLocal=0;
                const bySchool={};
                for(const school of Object.keys(data))bySchool[norm(school)]=school;
                for(const row of prepared){
                    const existingKey=bySchool[norm(row.school)]||row.school;
                    bySchool[norm(row.school)]=existingKey;
                    data[existingKey]=data[existingKey]||{};
                    const found=Object.values(data[existingKey]).some(x=>typeof x==='string'&&norm(x)===norm(row.student));
                    if(found){alreadyLocal++;continue;}
                    const childKey=db.ref().push().key;
                    data[existingKey][childKey]=row.student;
                    insertedLocal++;
                }
                inserted=insertedLocal;already=alreadyLocal;
                return insertedLocal?data:undefined;
            },undefined,false);
            if(!res.committed&&inserted)throw new Error('Okul listesi aynı anda güncellendi. Tekrar deneyin.');
            if(!res.committed)inserted=0;
            alert(`Excel/CSV tamamlandı.\nYeni öğrenci: ${inserted}\nÖnceden kayıtlı: ${already}\nDosyada tekrar eden: ${inFileDuplicates}\nEksik/geçersiz satır: ${invalid}${encoding?'\nKodlama: '+encoding:''}\n\nVar olan öğrenciler ve sıraları korunmuştur.`);
            fileInput.value='';okulListesiniYenile();
        }catch(err){console.error('Excel öğrenci aktarımı:',err);alert('Aktarım yapılamadı: '+(err?.message||err));}
    }

    function okulListesiniFiltrele() {
        const q = guvenliOkulAnahtari(document.getElementById('okulAramaInput')?.value || '');
        document.querySelectorAll('#okulListesi .school-accordion').forEach(el => {
            const match = !q || (el.dataset.schoolNorm || '').includes(q);
            el.style.display = match ? '' : 'none';
        });
    }

    async function okulListesiniYenile() {
        const kategori=secimler.kategori;
        const l=document.getElementById('okulListesi');if(!l)return;
        const rozet=document.getElementById('okulOzetRozet');
        if(rozet)rozet.textContent='Kontrol ediliyor…';
        l.innerHTML='<div class="puanlama-bilgi">Firebase öğrenci kayıtları yükleniyor…</div>';
        try{
            const s=await db.ref('okullar/'+kategori).once('value');
            if(!document.getElementById('okulListesi') || secimler.kategori!==kategori)return;
            l.innerHTML='';
            const okullar=[];
            s.forEach(o=>{
                const sayi=o.numChildren?.()??Object.keys(o.val()||{}).length;
                okullar.push({ad:o.key,sayi});
            });
            okullar.sort((a,b)=>a.ad.localeCompare(b.ad,'tr'));
            const ogrenciSayisi=okullar.reduce((n,x)=>n+x.sayi,0);
            if(rozet)rozet.textContent=`${okullar.length} okul · ${ogrenciSayisi} öğrenci`;
            const dl=document.getElementById('mevcutOkulOnerileri');
            if(dl)dl.innerHTML=okullar.map(x=>`<option value="${htmlEscape(x.ad)}"></option>`).join('');
            if(!okullar.length){
                l.innerHTML=`<div class="puanlama-bilgi">${htmlEscape(kategori)} kategorisinde Firebase üzerinde henüz okul/öğrenci kaydı bulunamadı.</div>`;
                return;
            }
            okullar.forEach(({ad,sayi})=>{
                const wrap=document.createElement('div');
                wrap.className='school-accordion';
                wrap.dataset.schoolNorm=guvenliOkulAnahtari(ad);
                const btn=document.createElement('button');
                btn.type='button';
                btn.className='school-accordion-head';
                const left=document.createElement('span');left.className='school-accordion-name';left.textContent='🏫 '+turkceBasHarfleriBuyut(ad);
                const right=document.createElement('span');right.className='school-accordion-meta';
                right.innerHTML=`<span class="count-pill">${sayi} öğrenci</span><span class="school-chevron">▾</span>`;
                btn.append(left,right);
                const inner=document.createElement('div');
                inner.id='list-'+hash32(ad);
                inner.className='school-accordion-body';
                inner.style.display='none';
                btn.onclick=()=>togg(ad,inner,wrap);
                wrap.append(btn,inner);
                l.appendChild(wrap);
            });
            l.className='schools-grid';
            okulListesiniFiltrele();
        }catch(err){
            if(rozet)rozet.textContent='Okunamadı';
            l.innerHTML='<div class="puanlama-bilgi hata">Firebase öğrenci listesi okunamadı: '+htmlEscape(err?.message||err)+'. Bu hata kayıtların silindiği anlamına gelmez.</div>';
        }
    }

    function ogrenciKaydet() { const school=turkceBasHarfleriBuyut(turkceMetinDuzelt(document.getElementById('okulAd').value)),student=turkceBasHarfleriBuyut(turkceMetinDuzelt(document.getElementById('ogrAd').value));if(!school||!student)return alert('Lütfen alanları boş bırakmayın!');const temizOkul=firebaseKeyTemizle(school);db.ref(`okullar/${secimler.kategori}/${temizOkul}`).push(student).then(()=>{toastGoster('Öğrenci veritabanına kaydedildi.','success');document.getElementById('ogrAd').value='';okulListesiniYenile();}).catch(err=>alert('Öğrenci kaydedilemedi: '+(err?.message||err))); }
    function togg(o,d,wrap) {
        const acik=d.style.display!=='none';
        document.querySelectorAll('#okulListesi .school-accordion').forEach(el=>el.classList.remove('is-open'));
        document.querySelectorAll('[id^="list-"]').forEach(el=>el.style.display='none');
        if(!acik){
            d.style.display='block';
            if(wrap)wrap.classList.add('is-open');
            ogrenciListesiniDoldur(o,d);
        }
    }
    function ogrenciListesiniDoldur(o,divElement){db.ref('okullar/'+secimler.kategori+'/'+o).once('value',s=>{
        divElement.innerHTML='';
        const head=document.createElement('div');head.className='school-detail-head';
        const schoolBtn=document.createElement('button');schoolBtn.type='button';schoolBtn.className='btn-inline-edit';
        schoolBtn.textContent='✏️ Okul Adını Düzenle';schoolBtn.onclick=()=>okulAdiniDegistir(o);
        const del=document.createElement('button');del.type='button';del.className='btn-inline-danger';
        del.textContent='🗑 Okulu Sil';del.onclick=()=>okulKompleSil(o);
        head.append(schoolBtn,del);divElement.appendChild(head);
        let idx=0;
        s.forEach(ogr=>{
            const rol=idx<3?`${idx+1}. Konuşmacı`:'Grup Sözcüsü';
            idx++;
            const row=document.createElement('div');row.className='student-row';
            const left=document.createElement('div');left.className='student-row-info';
            const badge=document.createElement('span');badge.className='student-role-badge';badge.textContent=rol;
            const span=document.createElement('span');span.className='student-row-name';span.textContent=ogr.val();
            left.append(badge,span);
            const actions=document.createElement('div');actions.className='student-row-actions';
            const edit=document.createElement('button');edit.type='button';edit.className='btn-inline-edit';
            edit.textContent='Düzenle';edit.onclick=()=>ogrenciAdiniDegistir(o,ogr.key,divElement);
            const delOgr=document.createElement('button');delOgr.type='button';delOgr.className='btn-inline-danger';
            delOgr.textContent='Sil';delOgr.onclick=()=>ogrenciSil(o,ogr.key,divElement);
            actions.append(edit,delOgr);
            row.append(left,actions);divElement.appendChild(row);
        });
    }).catch(err=>{divElement.textContent='Öğrenciler getirilemedi: '+(err?.message||err);});}

    // Bu işlemler yalnızca öğrenci kayıtlarının adını düzeltir; fikstürü/maç kimliğini değiştirmez.
    async function okulAdiniDegistir(eskiAd){
        if(!adminYetkiliMi())return alert('Yalnızca Yönetici Modülünden okul adı düzenlenebilir.');
        if(!firebaseBagli||!navigator.onLine)return alert('Okul adı değiştirmek için Firebase bağlantısı gerekli.');
        const kat=secimler.kategori;
        const girilen=prompt('Okulun yeni adını giriniz:',eskiAd);
        if(girilen===null)return;
        const girilenAd=turkceBasHarfleriBuyut(turkceMetinDuzelt(girilen)),yeniAd=firebaseKeyTemizle(girilenAd);
        if(!yeniAd)return alert('Okul adı boş olamaz.');
        if(yeniAd!==girilenAd&&!confirm('Firebase kayıt anahtarında kullanılamayan . # $ / [ ] karakterleri kaldırılacak.\n\nKaydedilecek okul adı: '+yeniAd+'\n\nDevam edilsin mi?'))return;
        if(yeniAd===eskiAd)return;
        if(!confirm(`Okul listesi adı değiştirilecek:\n${eskiAd} → ${yeniAd}\n\nÖğrenciler ve sıraları korunur. Resmî fikstür, maç sonuçları ve eski jüri puanları değiştirilmez. Devam edilsin mi?`))return;
        try{
            let hata='';
            const result=await db.ref('okullar/'+kat).transaction(cur=>{
                if(!cur||!Object.prototype.hasOwnProperty.call(cur,eskiAd)){hata='Eski okul kaydı bulunamadı.';return;}
                const ayni=Object.keys(cur).find(x=>x!==eskiAd&&skorEslesmeAnahtari(x)===skorEslesmeAnahtari(yeniAd));
                if(ayni){hata='Bu isimde bir okul zaten kayıtlı: '+ayni;return;}
                cur[yeniAd]=cur[eskiAd];delete cur[eskiAd];return cur;
            },undefined,false);
            if(!result.committed)return alert('Okul adı değiştirilemedi. '+(hata||'Liste başka cihazda güncellenmiş olabilir.'));
            // Yalnızca mevcut maçların öğrenci listesi KAYNAK bağlantılarını yeniden göster.
            // Hükümet/muhalefet tarafları, fikstür maçları ve kimlikleri aynen korunur.
            let uyari='';
            try{
                const [macSnap,eslSnap]=await Promise.all([
                    db.ref('maclar/'+kat).once('value'),
                    db.ref('okulEslemeleri/'+kat).once('value')
                ]);
                const updates={};
                macSnap.forEach(s=>{
                    const m=s.val();if(!m||!m.hukOkul||!m.muhOkul)return;
                    for(const [taraf,okul] of [['huk',m.hukOkul],['muh',m.muhOkul]]){
                        const kaynak=m.ogrenciKaynaklari?.[taraf];
                        if(kaynak===eskiAd||(!kaynak&&guvenliOkulAnahtari(okul)===guvenliOkulAnahtari(eskiAd)))
                            updates[`${s.key}/ogrenciKaynaklari/${taraf}`]=yeniAd;
                    }
                });
                if(Object.keys(updates).length)await db.ref('maclar/'+kat).update(updates);
                const eslUpdates={};
                eslSnap.forEach(s=>{if(s.val()===eskiAd)eslUpdates[s.key]=yeniAd;});
                if(Object.keys(eslUpdates).length){
                    await db.ref('okulEslemeleri/'+kat).update(eslUpdates);
                    okulEslemeleriCache[kat]={...(okulEslemeleriCache[kat]||{}),...eslUpdates};
                }
            }catch(err){uyari=' Mevcut bazı maçların öğrenci kaynağı bağlantısı güncellenemedi; Yönetici → Öğrenci Listesi Eşleştirmeleri alanından kontrol edin. Ayrıntı: '+(err?.message||err);}
            alert('Okulun kayıtlı adı değiştirildi. Fikstür ve eski puanlar korunmuştur.'+uyari);
            okulListesiniYenile();
        }catch(err){alert('Okul adı değiştirilemedi: '+(err?.message||err));}
    }

    async function ogrenciAdiniDegistir(okulAd,ogrKey,divElement){
        if(!adminYetkiliMi())return alert('Yalnızca Yönetici Modülünden öğrenci adı düzenlenebilir.');
        if(!firebaseBagli||!navigator.onLine)return alert('Öğrenci adı değiştirmek için Firebase bağlantısı gerekli.');
        const kat=secimler.kategori,norm=skorEslesmeAnahtari;
        try{
            const [oSnap,pSnap,mSnap]=await Promise.all([
                db.ref('okullar/'+kat+'/'+okulAd).once('value'),
                db.ref('puanlar/'+kat).once('value'),
                db.ref('maclar/'+kat).once('value')
            ]);
            const roster=oSnap.val()||{},onceki=roster[ogrKey];
            if(typeof onceki!=='string')return alert('Öğrenci kaydı bulunamadı; listeyi yenileyin.');
            const girilen=prompt('Öğrencinin yeni ad ve soyadını giriniz:',onceki);
            if(girilen===null)return;
            const yeniAd=turkceMetinDuzelt(girilen);
            if(!yeniAd)return alert('Öğrenci adı boş olamaz.');
            if(norm(yeniAd)===norm(onceki))return;
            if(Object.keys(roster).some(k=>k!==ogrKey&&norm(roster[k])===norm(yeniAd)))
                return alert('Bu okulda aynı isimde başka bir öğrenci zaten var.');
            const maclar=mSnap.val()||{},schoolKey=norm(okulAd),relatedMatches=new Set();
            Object.entries(maclar).forEach(([mid,m])=>{
                if(norm(m?.ogrenciKaynaklari?.huk||m?.hukOkul)===schoolKey||
                   norm(m?.ogrenciKaynaklari?.muh||m?.muhOkul)===schoolKey)relatedMatches.add(mid);
            });
            const scoreMoves=[];
            pSnap.forEach(ch=>{
                const v=ch.val(),s=v?.secim||{};
                if(!v?.puanlar||!s.ogr)return;
                const mid=kayitMacId(v),m=maclar[mid]||{};
                const side=s.taraf==='HÜKÜMET'?'huk':s.taraf==='MUHALEFET'?'muh':
                    (norm(s.okul)===norm(m.hukOkul)?'huk':norm(s.okul)===norm(m.muhOkul)?'muh':'');
                const source=side?(m.ogrenciKaynaklari?.[side]||(side==='huk'?m.hukOkul:m.muhOkul)):'';
                const belongs=norm(source)===schoolKey||norm(s.okul)===schoolKey;
                const label=String(s.ogr||''),bare=label.split(' (')[0].trim();
                if(!belongs||norm(bare)!==norm(onceki))return;
                const nextSecim={...s,ogr:yeniAd+label.slice(bare.length)};
                scoreMoves.push({mid,oldKey:ch.key,newKey:puanKayitKimligi(nextSecim,mid),
                    record:{...v,secim:nextSecim,previousStudentName:onceki,studentNameUpdatedAt:Date.now()}});
                relatedMatches.add(mid);
            });
            const draftSnaps=await Promise.all([...relatedMatches].map(mid=>
                db.ref('puanTaslaklari/'+kat+'/'+mid).once('value').then(s=>({mid,snap:s}))
            ));
            const draftMoves=[];
            for(const {mid,snap} of draftSnaps){
                const m=maclar[mid]||{};
                snap.forEach(ch=>{
                    const v=ch.val(),s=v?.secim||{};
                    if(!v?.puanlar||!s.ogr)return;
                    const side=s.taraf==='HÜKÜMET'?'huk':s.taraf==='MUHALEFET'?'muh':'';
                    const source=side?(m.ogrenciKaynaklari?.[side]||(side==='huk'?m.hukOkul:m.muhOkul)):'';
                    if(norm(source)!==schoolKey&&norm(s.okul)!==schoolKey)return;
                    const label=String(s.ogr||''),bare=label.split(' (')[0].trim();
                    if(norm(bare)!==norm(onceki))return;
                    const nextSecim={...s,ogr:yeniAd+label.slice(bare.length)};
                    draftMoves.push({mid,oldKey:ch.key,newKey:puanKayitKimligi(nextSecim,mid),
                        record:{...v,secim:nextSecim,previousStudentName:onceki,studentNameUpdatedAt:Date.now()}});
                });
            }
            const scoreNewKeys=new Set();
            for(const x of scoreMoves){
                if(scoreNewKeys.has(x.newKey))return alert('Ad değişikliği durduruldu: yeni puan kimliği çakışıyor. Hiçbir veri değiştirilmedi.');
                scoreNewKeys.add(x.newKey);
                if(x.newKey!==x.oldKey&&pSnap.child(x.newKey).exists())
                    return alert('Ad değişikliği durduruldu: yeni öğrenci kimliğinde zaten puan kaydı var. Hiçbir veri değiştirilmedi.');
            }
            const draftNewKeys=new Set();
            for(const x of draftMoves){
                const key=x.mid+'|'+x.newKey;
                if(draftNewKeys.has(key))return alert('Ad değişikliği durduruldu: yeni taslak kimliği çakışıyor. Hiçbir veri değiştirilmedi.');
                draftNewKeys.add(key);
                const snap=draftSnaps.find(y=>y.mid===x.mid)?.snap;
                if(x.newKey!==x.oldKey&&snap?.child(x.newKey).exists())
                    return alert('Ad değişikliği durduruldu: yeni öğrenci kimliğinde zaten bulut taslağı var. Hiçbir veri değiştirilmedi.');
            }
            const updates={};
            updates['okullar/'+kat+'/'+okulAd+'/'+ogrKey]=yeniAd;
            for(const x of scoreMoves){
                updates['puanlar/'+kat+'/'+x.newKey]=x.record;
                if(x.newKey!==x.oldKey)updates['puanlar/'+kat+'/'+x.oldKey]=null;
            }
            for(const x of draftMoves){
                updates['puanTaslaklari/'+kat+'/'+x.mid+'/'+x.newKey]=x.record;
                if(x.newKey!==x.oldKey)updates['puanTaslaklari/'+kat+'/'+x.mid+'/'+x.oldKey]=null;
            }
            const aliasKey=macOgrenciAliasAnahtari(onceki);
            for(const mid of relatedMatches)
                updates['maclar/'+kat+'/'+mid+'/ogrenciAdEslemeleri/'+aliasKey]=yeniAd;
            await db.ref().update(updates);
            ogrenciListesiniDoldur(okulAd,divElement);
            alert('Öğrenci adı güncellendi.\n\nTaşınan resmî jüri puanı: '+scoreMoves.length+
                '\nTaşınan bulut taslağı: '+draftMoves.length+
                '\nEski işlem günlükleri ve çevrimdışı kayıtlar yeni adla eşleştirilecek.\n'+
                'Fikstür ve kesinleşmiş maç sonuçları değiştirilmedi.');
        }catch(err){
            console.error('Öğrenci adı güncelleme hatası:',err);
            alert('Öğrenci adı değiştirilemedi: '+(err?.message||err));
        }
    }

    // Yalnızca yönetici alanında, resmî maçla öğrenci listesi kaynağını ilişkilendirir.
    let yonEslemeMaclari=new Map();
    let yonEslemeOkullari={};
    async function renderYoneticiOgrenciEsleme(){
        if(!adminYetkiliMi())return alert('Öğrenci listesi eşleştirmeleri için yönetici girişi gerekli.');
        dinleyicileriTemizle();
        const kat=secimler.kategori;
        document.getElementById('app').innerHTML=`<div class="card" style="max-width:940px">
            <h2>Yönetici · Öğrenci Listesi Eşleştirmeleri</h2>
            <p class="sure-hint">Bu işlem <b>maç eşleşmesini değiştirmez</b>. Yalnızca fikstürdeki okul adını kayıtlı öğrenci listesine bağlar. Doğru eşleşmiş maçlarda ayrıca onay istenmez.</p>
            <div id="yonEslemeDurum" class="puanlama-bilgi">Sabit fikstür ve okul kayıtları kontrol ediliyor…</div>
            <label class="puanlama-etiket">Resmî karşılaşma (${htmlEscape(kat)})</label>
            <select id="yonEslemeMac" onchange="yoneticiEslemePanelGuncelle()"></select>
            <div id="yonEslemePanel"></div>
            <button class="btn" style="background:#475569" onclick="renderOgrenci()">← Okullar ve Öğrenciler</button>
        </div>`;
        try{
            const [fixture,rosterSnap,macSnap]=await Promise.all([
                puanlamaFiksturMaclariniOku(),
                db.ref('okullar/'+kat).once('value'),
                db.ref('maclar/'+kat).once('value'),
                okulEslemeleriniYukle(kat)
            ]);
            if(!document.getElementById('yonEslemeMac')||secimler.kategori!==kat)return;
            yonEslemeOkullari=puanlamaRosteriGetir(rosterSnap);
            const mevcut=macSnap.val()||{};
            yonEslemeMaclari=new Map();
            const fixtures=fixture.filter(m=>m.cat===(kat==='LİSE'?'lise':'ortaokul')&&puanlamaGecerliFiksturMaci(m));
            for(const m of fixtures){
                const id=macKimligiOlustur(kat,m.team1,m.team2);
                yonEslemeMaclari.set(id,puanlamaFiksturMacKaydi(m,mevcut[id]||{}));
            }
            const select=document.getElementById('yonEslemeMac');
            const bugunKey=yerelGunAnahtari();
            const liste=[...yonEslemeMaclari.values()];
            const bugunMaclar=liste.filter(m=>raporFiksturTarihAnahtari(m.fiksturTarih||'')===bugunKey);
            const digerMaclar=liste.filter(m=>raporFiksturTarihAnahtari(m.fiksturTarih||'')!==bugunKey);
            const opt=m=>`<option value="${htmlEscape(m.id)}">#${m.fiksturNo} · ${htmlEscape(m.fiksturTarih||'')} ${htmlEscape(m.fiksturSaat||'')} · ${htmlEscape(m.hukOkul)} — ${htmlEscape(m.muhOkul)}</option>`;
            select.innerHTML='<option value="">Maç seçiniz</option>'+
                (bugunMaclar.length?'<optgroup label="📅 Bugünün Maçları">'+bugunMaclar.map(opt).join('')+'</optgroup>':'')+
                (digerMaclar.length?'<optgroup label="'+(bugunMaclar.length?'Diğer Günlerin Maçları':'Resmî Maçlar')+'">'+digerMaclar.map(opt).join('')+'</optgroup>':'');
            document.getElementById('yonEslemeDurum').textContent=`${yonEslemeMaclari.size} resmî maç, ${Object.keys(yonEslemeOkullari).length} kayıtlı okul.${bugunMaclar.length?' Bugünün maçı otomatik seçildi.':''}`;
            const acikBugun=bugunMaclar.filter(m=>!['kapali','iptal'].includes(m.durum));
            const simdi=Date.now();
            const aktifAday=acikBugun.find(m=>{
                const aralik=puanlamaMacSaatAraliginiCoz(m);
                return aralik&&aralik.baslangic<=simdi&&simdi<=aralik.bitis;
            })||acikBugun[0]||bugunMaclar[0]||null;
            if(aktifAday){
                select.value=aktifAday.id;
                yoneticiEslemePanelGuncelle();
            }
        }catch(err){const d=document.getElementById('yonEslemeDurum');if(d){d.className='puanlama-bilgi hata';d.textContent='Veri okunamadı: '+(err?.message||err);}}
    }

    function yoneticiEslemePanelGuncelle(){
        const panel=document.getElementById('yonEslemePanel');if(!panel)return;
        const m=yonEslemeMaclari.get(document.getElementById('yonEslemeMac')?.value);
        if(!m){panel.innerHTML='';return;}
        const keys=Object.keys(yonEslemeOkullari).sort((a,b)=>a.localeCompare(b,'tr'));
        const find=ad=>{
            const kalici=okulEslemesiBul(secimler.kategori,ad,yonEslemeOkullari);
            if(kalici)return kalici;
            return keys.find(k=>guvenliOkulAnahtari(k)===guvenliOkulAnahtari(ad))||'';
        };
        const kaynaklar={
            huk:yonEslemeOkullari[m.ogrenciKaynaklari?.huk]?.length?m.ogrenciKaynaklari.huk:find(m.hukOkul),
            muh:yonEslemeOkullari[m.ogrenciKaynaklari?.muh]?.length?m.ogrenciKaynaklari.muh:find(m.muhOkul)
        };
        const hazır=['huk','muh'].every(t=>kaynaklar[t]&&yonEslemeOkullari[kaynaklar[t]]?.length);
        if(hazır){
            panel.innerHTML=`<div class="puanlama-bilgi">✅ Bu maçın iki öğrenci listesi bağlı. <b>${htmlEscape(m.hukOkul)}</b>: ${htmlEscape(kaynaklar.huk)} (${yonEslemeOkullari[kaynaklar.huk].length}) · <b>${htmlEscape(m.muhOkul)}</b>: ${htmlEscape(kaynaklar.muh)} (${yonEslemeOkullari[kaynaklar.muh].length}). Değişiklik gerekmiyor.</div>
                <details><summary class="sure-hint" style="cursor:pointer;color:#93c5fd">Yönetici olarak bağlı öğrenci listesini değiştirmek</summary><div id="yonEslemeForm"></div></details>`;
            const details=panel.querySelector('details');details.addEventListener('toggle',()=>{if(details.open)yoneticiEslemeFormunuDoldur(m,kaynaklar,keys);});
            return;
        }
        panel.innerHTML='<div class="puanlama-bilgi hata">Fikstürdeki okullardan en az birinin öğrenci listesi bulunamadı. Yalnızca kayıtlı öğrenci listesi kaynağını seçin; maç tarafları değişmeyecek.</div><div id="yonEslemeForm"></div>';
        yoneticiEslemeFormunuDoldur(m,kaynaklar,keys);
    }

    function yoneticiEslemeFormunuDoldur(m,kaynaklar,keys){
        const form=document.getElementById('yonEslemeForm');if(!form)return;
        const select=(taraf,label)=>`<label class="puanlama-etiket">${label}: ${htmlEscape(taraf==='huk'?m.hukOkul:m.muhOkul)}</label>
            <select id="yonEsleme_${taraf}"><option value="">Öğrenci listesi seçiniz</option>
            ${keys.map(n=>`<option value="${htmlEscape(n)}" ${kaynaklar[taraf]===n?'selected':''}>${htmlEscape(n)} (${yonEslemeOkullari[n].length} öğrenci)</option>`).join('')}</select>`;
        form.innerHTML=select('huk','Hükümet')+select('muh','Muhalefet')+
            '<button class="btn" style="background:#1d4ed8" onclick="yoneticiOgrenciEslemeKaydet()">🔒 Öğrenci Listesi Bağlantılarını Kaydet</button>';
    }

    async function yoneticiOgrenciEslemeKaydet(){
        if(!adminYetkiliMi()||!firebaseBagli||!navigator.onLine)return alert('Çevrimiçi yönetici yetkisi gerekli.');
        const kat=secimler.kategori,m=yonEslemeMaclari.get(document.getElementById('yonEslemeMac')?.value);
        if(!m)return alert('Resmî fikstürden maç seçiniz.');
        const huk=document.getElementById('yonEsleme_huk')?.value||'',muh=document.getElementById('yonEsleme_muh')?.value||'';
        if(!huk||!muh||!yonEslemeOkullari[huk]?.length||!yonEslemeOkullari[muh]?.length)return alert('Her iki taraf için öğrencisi bulunan okul seçiniz.');
        if(huk===muh)return alert('İki taraf aynı öğrenci listesine bağlanamaz.');
        const current=m.ogrenciKaynaklari||{};
        if(current.huk===huk&&current.muh===muh)return alert('Öğrenci listesi zaten bağlı; değişiklik yapılmadı.');
        try{
            const scores=await db.ref('puanlar/'+kat).once('value');
            const puandan=surePuandanOgrenciListesi(scores,m.id);
            const hasScore=puandan.huk.length>0||puandan.muh.length>0;
            if(hasScore){
                // Maç oynanmışsa mevcut ve hâlâ geçerli bir kaynak bağlantısını değiştirme.
                const kaynakGecerli=taraf=>current[taraf]&&yonEslemeOkullari[current[taraf]]?.length;
                if((kaynakGecerli('huk')&&current.huk!==huk)||(kaynakGecerli('muh')&&current.muh!==muh))
                    return alert('Bu maçta jüri puanı varken halen geçerli bir öğrenci listesi bağlantısı değiştirilemez.');
                for(const [taraf,kaynak] of [['huk',huk],['muh',muh]]){
                    const secilen=new Set((yonEslemeOkullari[kaynak]||[]).map(skorEslesmeAnahtari));
                    const eksik=puandan[taraf].filter(ad=>!secilen.has(skorEslesmeAnahtari(ad)));
                    if(eksik.length)return alert('Bu listede daha önce puanlanan öğrenciler yok: '+eksik.join(', ')+'. Doğru okul listesini seçin.');
                }
                if(!confirm('Bu maçta jüri puanları var. Yalnızca EKSİK/KOPUK öğrenci kaynağı bağlantısı onarılacak; eski puanlar, maç sonucu ve fikstür değiştirilmeyecek. Seçilen öğrenci listelerinin doğru olduğundan emin misiniz?'))return;
            }
            const res=await db.ref(`maclar/${kat}/${m.id}`).transaction(cur=>{
                if(['kapali','iptal'].includes(cur?.durum))return;
                if(cur?.hukOkul&&(cur.hukOkul!==m.hukOkul||cur.muhOkul!==m.muhOkul))return;
                if((cur?.ogrenciKaynaklari?.huk||'')!==(current.huk||'')||(cur?.ogrenciKaynaklari?.muh||'')!==(current.muh||''))return;
                return {...cur,id:m.id,kategori:kat,hukOkul:m.hukOkul,muhOkul:m.muhOkul,
                    etiket:m.etiket,durum:cur?.durum||'acik',fiksturNo:m.fiksturNo||null,
                    ogrenciKaynaklari:{huk,muh},createdAt:cur?.createdAt||Date.now(),updatedAt:Date.now()};
            },undefined,false);
            if(!res.committed)return alert('Maç kapalı veya eşleştirme başka cihazda değişti; tekrar kontrol edin.');
            await okulEslemesiKaydet(kat,[[m.hukOkul,huk],[m.muhOkul,muh]]);
            m.ogrenciKaynaklari={huk,muh};yoneticiEslemePanelGuncelle();
            alert('Öğrenci listesi bağlantısı bu maç ve bu okulların tüm sonraki maçları için kalıcı olarak kaydedildi. Resmî fikstür ve maç eşleşmesi değişmedi.');
        }catch(err){alert('Öğrenci listesi bağlantısı kaydedilemedi: '+(err?.message||err));}
    }    function ogrenciSil(okulAd,ogrKey,divElement){if(confirm('Bu öğrenciyi silmek istediğinize emin misiniz?'))db.ref(`okullar/${secimler.kategori}/${okulAd}/${ogrKey}`).remove().then(()=>ogrenciListesiniDoldur(okulAd,divElement));}
    function okulKompleSil(okulAd){if(confirm(`${okulAd} okulunu ve tüm öğrencilerini listeden tamamen silmek istediğinize emin misiniz?`))db.ref(`okullar/${secimler.kategori}/${okulAd}`).remove().then(()=>{alert('Okul tamamen temizlendi.');okulListesiniYenile();});}

    