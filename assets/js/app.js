/* 그린기획 — 인터랙션 */
(function () {
  'use strict';

  var d = document;
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ------------------------------------------------------------------
     Header
  ------------------------------------------------------------------ */
  var header = d.getElementById('site-header');
  var menuBtn = d.getElementById('menu-btn');
  var drawer = d.getElementById('mobile-drawer');

  function onScroll() {
    header.classList.toggle('is-scrolled', window.scrollY > 12);
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  function closeMenu() {
    header.classList.remove('is-open');
    menuBtn.setAttribute('aria-expanded', 'false');
    drawer.hidden = true;
    var lbl = menuBtn.querySelector('.menu-label');
    if (lbl) lbl.textContent = '메뉴';
  }

  menuBtn.addEventListener('click', function () {
    var open = header.classList.toggle('is-open');
    menuBtn.setAttribute('aria-expanded', String(open));
    drawer.hidden = !open;
    var lbl = menuBtn.querySelector('.menu-label');
    if (lbl) lbl.textContent = open ? '닫기' : '메뉴';
  });

  drawer.addEventListener('click', function (e) {
    if (e.target.closest('a')) closeMenu();
  });

  d.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && header.classList.contains('is-open')) {
      closeMenu();
      menuBtn.focus();
    }
  });

  window.addEventListener('resize', function () {
    if (window.innerWidth > 1000) closeMenu();
  });

  /* ------------------------------------------------------------------
     Products
  ------------------------------------------------------------------ */
  var grid = d.getElementById('product-grid');
  var products = window.PRODUCTS || [];
  var catName = {
    outdoor: '실외 도로반사경',
    special: '사각·특수형',
    mini: '소형 mini PA',
    indoor: '실내·스탠드형'
  };

  function cardHTML(p) {
    return '' +
      '<article class="p-card" data-cat="' + p.cat + '">' +
        '<div class="p-media' + (p.fit === 'contain' ? ' is-contain' : '') + '">' +
          '<img src="' + p.image + '" alt="' + p.alt + '" width="900" height="675" loading="lazy">' +
          '<span class="p-cat">' + p.catLabel + '</span>' +
          '<span class="p-model">' + p.code + '</span>' +
        '</div>' +
        '<div class="p-body">' +
          '<h3 class="p-title">' + p.name + '</h3>' +
          '<p class="p-spec">' + p.spec + '</p>' +
          '<p class="p-desc">' + p.summary + '</p>' +
          '<span class="p-more">상세 보기 <span class="plus" aria-hidden="true">+</span></span>' +
        '</div>' +
        '<button class="p-open" type="button" data-product="' + p.id + '">' +
          '<span>' + p.name + ' 상세 보기</span>' +
        '</button>' +
      '</article>';
  }

  if (grid) {
    grid.innerHTML = products.map(cardHTML).join('');

    var chips = Array.prototype.slice.call(d.querySelectorAll('.chip'));

    function applyFilter(cat) {
      var shown = 0;
      Array.prototype.forEach.call(grid.children, function (card) {
        var match = cat === 'all' || card.getAttribute('data-cat') === cat;
        card.classList.toggle('is-hidden', !match);
        if (match) {
          shown++;
          if (!reduceMotion) {
            card.style.animation = 'none';
            void card.offsetWidth;
            card.style.animation = '';
          }
        }
      });
      chips.forEach(function (c) {
        var on = c.getAttribute('data-filter') === cat;
        c.classList.toggle('is-active', on);
        c.setAttribute('aria-pressed', String(on));
      });
    }

    chips.forEach(function (chip) {
      chip.addEventListener('click', function () {
        applyFilter(chip.getAttribute('data-filter'));
      });
    });
  }

  /* ------------------------------------------------------------------
     Product modal
  ------------------------------------------------------------------ */
  var modal = d.getElementById('product-modal');
  var modalImg = d.getElementById('modal-image');
  var modalZoom = d.getElementById('modal-zoom');
  var modalCat = d.getElementById('modal-cat');
  var modalTitle = d.getElementById('modal-title');
  var modalModel = d.getElementById('modal-model');
  var modalDesc = d.getElementById('modal-desc');
  var modalSpecs = d.getElementById('modal-specs');
  var modalUses = d.getElementById('modal-uses');
  var modalCloseBtn = modal.querySelector('.modal-close');
  var lastFocus = null;

  function openModal(p, trigger) {
    lastFocus = trigger || null;
    modalImg.src = p.image;
    modalImg.alt = p.alt;
    modalImg.parentElement.classList.toggle('is-contain', p.fit === 'contain');
    modalZoom.href = p.image;
    modalCat.textContent = p.catLabel;
    modalTitle.textContent = p.name;
    modalModel.textContent = p.spec;
    modalDesc.textContent = p.desc;
    modalSpecs.innerHTML = p.specs.map(function (row) {
      return '<div><dt>' + row[0] + '</dt><dd>' + row[1] + '</dd></div>';
    }).join('');
    modalUses.innerHTML = p.uses.map(function (u) { return '<li>' + u + '</li>'; }).join('');

    modal.hidden = false;
    d.body.style.overflow = 'hidden';
    var bar = d.getElementById('mobile-bar');
    if (bar) bar.style.visibility = 'hidden';
    modalCloseBtn.focus();
  }

  function closeModal() {
    modal.hidden = true;
    d.body.style.overflow = '';
    var bar = d.getElementById('mobile-bar');
    if (bar) bar.style.visibility = '';
    if (lastFocus) lastFocus.focus();
  }

  if (grid) {
    grid.addEventListener('click', function (e) {
      var btn = e.target.closest('.p-open');
      if (!btn) return;
      var p = products.filter(function (x) { return x.id === btn.getAttribute('data-product'); })[0];
      if (p) openModal(p, btn);
    });
  }

  modal.addEventListener('click', function (e) {
    if (e.target.closest('[data-close]')) closeModal();
  });

  d.addEventListener('keydown', function (e) {
    if (modal.hidden) return;
    if (e.key === 'Escape') { closeModal(); return; }
    if (e.key !== 'Tab') return;
    var focusables = modal.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])');
    if (!focusables.length) return;
    var first = focusables[0];
    var last = focusables[focusables.length - 1];
    if (e.shiftKey && d.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && d.activeElement === last) { e.preventDefault(); first.focus(); }
  });

  /* ------------------------------------------------------------------
     Process tabs
  ------------------------------------------------------------------ */
  var steps = [
    {
      image: 'assets/img/process-molding.webp',
      alt: '성형을 마치고 적재된 반사경 원판',
      tag: '01 / 성형',
      title: '원판 성형',
      desc: '폴리카보네이트(PC) 판을 곡면으로 성형해 반사경의 원판을 만듭니다. 성형의 균일도가 반사면의 왜곡을 좌우하기에, 이 단계에서 모양을 먼저 잡습니다.',
      points: ['곡면 성형 후 치수·외관 확인', '코팅 전 원판 세척·정렬']
    },
    {
      image: 'assets/img/process-coating.webp',
      alt: '진공증착 설비에 반사경 원판을 거는 작업자',
      tag: '02 / 진공증착',
      title: '진공증착 코팅',
      desc: '자체 진공증착 설비 안에서 알루미늄을 얇게 증착해 반사면을 만듭니다. 도금이 아니라 진공 상태에서 입히기 때문에 곡면 전체의 반사 품질을 고르게 잡을 수 있습니다.',
      points: ['자체 진공증착 설비 운영', '원판을 설비에 걸어 코팅·회수']
    },
    {
      image: 'assets/img/process-assembly.webp',
      alt: '아연도금 백판에 브래킷을 조립한 반사경 뒷면',
      tag: '03 / 조립',
      title: '브래킷·후면 조립',
      desc: '아연도금 백판에 브래킷을 조립하고, 체결 볼트와 마감 상태를 확인합니다. 설치 각도를 맞출 수 있도록 브래킷 방향도 함께 잡습니다.',
      points: ['아연도금 백판·브래킷 사용', '볼트 체결과 각도 확인']
    },
    {
      image: 'assets/img/process-shipping.webp',
      alt: '규격이 표기된 포장 박스와 출하 대기 중인 반사경',
      tag: '04 / 출하',
      title: '검수·출하',
      desc: '뒷판 각인과 외관, 브래킷 결속을 마지막으로 확인한 뒤 포장해 출하합니다. 박스에는 Φ600·Φ800·Φ1,000 규격을 표기합니다.',
      points: ['각인·외관·결속 최종 검수', '규격 표기 후 포장·출하']
    }
  ];

  var stepBtns = Array.prototype.slice.call(d.querySelectorAll('.step'));
  var stepPanel = d.getElementById('step-panel');
  var stepImg = d.getElementById('step-image');
  var stepTag = d.getElementById('step-tag');
  var stepTitle = d.getElementById('step-title');
  var stepDesc = d.getElementById('step-desc');
  var stepPoints = d.getElementById('step-points');

  function showStep(i) {
    var s = steps[i];
    if (!s) return;
    stepBtns.forEach(function (b, idx) {
      var on = idx === i;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
    });
    stepPanel.setAttribute('aria-labelledby', 'step-tab-' + i);
    stepImg.src = s.image;
    stepImg.alt = s.alt;
    stepImg.style.animation = 'none';
    void stepImg.offsetWidth;
    stepImg.style.animation = '';
    stepTag.textContent = s.tag;
    stepTitle.textContent = s.title;
    stepDesc.textContent = s.desc;
    stepPoints.innerHTML = s.points.map(function (p) { return '<li>' + p + '</li>'; }).join('');
  }

  stepBtns.forEach(function (btn, i) {
    btn.addEventListener('click', function () { showStep(i); });
    btn.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowRight' && e.key !== 'ArrowUp' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      var next = (e.key === 'ArrowDown' || e.key === 'ArrowRight') ? (i + 1) % steps.length : (i - 1 + steps.length) % steps.length;
      stepBtns[next].focus();
      showStep(next);
    });
  });

  /* ------------------------------------------------------------------
     Video
  ------------------------------------------------------------------ */
  var video = d.getElementById('depo-video');
  var playBtn = d.getElementById('video-play');
  if (video && playBtn) {
    playBtn.addEventListener('click', function () {
      video.play().then(function () {
        playBtn.classList.add('is-playing');
      }).catch(function () {
        playBtn.classList.remove('is-playing');
      });
    });
    video.addEventListener('click', function () {
      if (video.paused) {
        video.play();
        playBtn.classList.add('is-playing');
      } else {
        video.pause();
        playBtn.classList.remove('is-playing');
      }
    });
    video.addEventListener('pause', function () { playBtn.classList.remove('is-playing'); });
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (!en.isIntersecting && !video.paused) {
            video.pause();
          }
        });
      }, { threshold: 0 }).observe(video);
    }
  }

  /* ------------------------------------------------------------------
     Copy address + toast
  ------------------------------------------------------------------ */
  var toast = d.getElementById('toast');
  var toastTimer = null;
  function showToast(msg) {
    toast.textContent = msg;
    toast.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toast.classList.remove('is-visible'); }, 2200);
  }

  var copyBtn = d.getElementById('copy-addr');
  if (copyBtn) {
    copyBtn.addEventListener('click', function () {
      var text = d.getElementById('addr-text').textContent.trim();
      function done() { showToast('주소를 복사했습니다'); }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done).catch(fallback);
      } else {
        fallback();
      }
      function fallback() {
        var ta = d.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.top = '-1000px';
        d.body.appendChild(ta);
        ta.select();
        try { d.execCommand('copy'); done(); } catch (err) { showToast('주소를 복사하지 못했습니다'); }
        d.body.removeChild(ta);
      }
    });
  }

  /* ------------------------------------------------------------------
     Mobile sticky bar
  ------------------------------------------------------------------ */
  var hero = d.getElementById('top');
  var bar = d.getElementById('mobile-bar');
  if (hero && bar && 'IntersectionObserver' in window) {
    new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        var show = !en.isIntersecting;
        bar.hidden = false;
        bar.classList.toggle('is-visible', show);
      });
    }, { rootMargin: '-70% 0px 0px 0px' }).observe(hero);
  }

  /* ------------------------------------------------------------------
     Scrollspy
  ------------------------------------------------------------------ */
  var navLinks = Array.prototype.slice.call(d.querySelectorAll('.nav-links a'));
  var sections = navLinks.map(function (a) {
    return d.querySelector(a.getAttribute('href'));
  }).filter(Boolean);

  if (sections.length) {
    var currentId = '';
    function setCurrent(id) {
      if (id === currentId) return;
      currentId = id;
      navLinks.forEach(function (a) {
        a.classList.toggle('is-current', a.getAttribute('href') === '#' + id);
      });
    }
    function spyOnScroll() {
      var mark = window.scrollY + (header.offsetHeight || 100) + 24;
      var active = '';
      sections.forEach(function (s) {
        if (s.offsetTop <= mark) active = s.id;
      });
      setCurrent(active);
    }
    window.addEventListener('scroll', spyOnScroll, { passive: true });
    window.addEventListener('resize', spyOnScroll);
    spyOnScroll();
  }

  /* ------------------------------------------------------------------
     Reveal on scroll
  ------------------------------------------------------------------ */
  if (!reduceMotion && 'IntersectionObserver' in window) {
    var revealTargets = d.querySelectorAll(
      '.section-head, .about-figure, .fact-list, .filter-bar, .product-note, .process-layout, .process-video, .quality-figure, .q-card, .checklist, .supply-copy, .supply-cta, .contact-copy, .contact-figure, .stat'
    );
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) {
          en.target.classList.add('is-in');
          io.unobserve(en.target);
        }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });

    Array.prototype.forEach.call(revealTargets, function (el) {
      el.classList.add('reveal');
      io.observe(el);
    });

    /* safety: if something never intersects, reveal it anyway */
    setTimeout(function () {
      Array.prototype.forEach.call(revealTargets, function (el) {
        if (!el.classList.contains('is-in')) el.classList.add('is-in');
      });
    }, 4000);
  }

  /* ------------------------------------------------------------------
     Year
  ------------------------------------------------------------------ */
  var year = d.getElementById('year');
  if (year) year.textContent = new Date().getFullYear();
})();
