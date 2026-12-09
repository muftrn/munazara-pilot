// --- BAŞLATMA ---
    window.addEventListener('online',()=>{networkDurumunuGuncelle();offlineKuyruguGonder();});
    window.addEventListener('offline',networkDurumunuGuncelle);
    db.ref('.info/connected').on('value',s=>{
        firebaseBagli=s.val()===true;
        networkDurumunuGuncelle();
        if(firebaseBagli){
            offlineKuyruguGonder();
            void juriSureAuditKuyrugunuGonder();
            void juriCihazDurumunuGuncelle(true);
        }
    });
    function yeniGunJuriKilidiKontrol(){
        const oncekiVar=!!(secimler.juri||secimler.juriAd);
        const aktif=juriOturumuGetir();
        if(oncekiVar&&!aktif&&document.getElementById('juriOturumPanel')&&typeof renderPuanlamaSecim==='function'){
            renderPuanlamaSecim();
        }
    }

    setInterval(()=>{
        yeniGunJuriKilidiKontrol();
        offlineKuyruguGonder();
        void juriSureAuditKuyrugunuGonder();
        void juriCihazDurumunuGuncelle();
    },15000);
    window.addEventListener('focus',yeniGunJuriKilidiKontrol);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)yeniGunJuriKilidiKontrol();});

    window.onload=function(){
        const oturum=juriOturumuGetir();
        if(oturum){secimler.juri=oturum.juri;secimler.juriAd=oturum.ad;secimleriKaydet();}
        networkDurumunuGuncelle();
        anaMenu();
        // Yalnız ekran kökü değiştiğinde gezinme denetimini güncelle.
        const app=document.getElementById('app');
        new MutationObserver(ustGezinmeyiGuncelle).observe(app,{childList:true});
        ustGezinmeyiGuncelle();
        sonucDuyurulariniDinle();
    };
