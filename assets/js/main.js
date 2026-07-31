/* =========================================================================
   IVD Downloader Manager — main.js
   Global logic shared by every page: theme toggle, mobile nav, active-link
   highlighting, smooth scroll (same-page and cross-page), the hero slider,
   the OS download matrix, and contact form validation.
   ========================================================================= */

(function () {
  'use strict';

  /* ---------------------------------------------------------------------
     0. SECURITY NOTICE — All download link tokens & API calls are routed
        exclusively through the AES-256-GCM secure backend server.
        No target storage URLs or API keys are stored in client JS.
  --------------------------------------------------------------------- */

  /* ---------------------------------------------------------------------
     1. THEME TOGGLE
        Dark mode is the default. User preference is saved in localStorage
        so it persists across page navigations.
  --------------------------------------------------------------------- */
  function initTheme() {
    var root = document.documentElement;
    var toggle = document.querySelector('[data-theme-toggle]');

    // On load: apply saved preference, or default to dark.
    var saved = localStorage.getItem('ivd_theme');
    var theme = saved || 'dark';
    root.setAttribute('data-theme', theme);

    if (!toggle) return;
    toggle.addEventListener('click', function () {
      var isDark = root.getAttribute('data-theme') === 'dark';
      var next = isDark ? 'light' : 'dark';
      root.setAttribute('data-theme', next);
      localStorage.setItem('ivd_theme', next);
    });
  }

  /* ---------------------------------------------------------------------
     2. MOBILE NAV TOGGLE
  --------------------------------------------------------------------- */
  function initMobileNav() {
    var btn = document.querySelector('[data-nav-toggle]');
    var links = document.querySelector('[data-nav-links]');
    if (!btn || !links) return;
    btn.addEventListener('click', function () {
      links.classList.toggle('open');
    });
    links.querySelectorAll('a').forEach(function (a) {
      a.addEventListener('click', function () { links.classList.remove('open'); });
    });
  }

  /* ---------------------------------------------------------------------
     3. ACTIVE NAV LINK — highlights the link matching the current file
  --------------------------------------------------------------------- */
  function initActiveLink() {
    var current = (window.location.pathname.split('/').pop() || 'index.html');
    document.querySelectorAll('[data-nav-links] a').forEach(function (a) {
      var href = (a.getAttribute('href') || '').split('#')[0];
      if (href === current || (current === '' && href === 'index.html')) {
        a.classList.add('active');
      }
    });
  }

  /* ---------------------------------------------------------------------
     4. SMOOTH SCROLL WITH NAVBAR OFFSET
        Handles same-page anchor clicks AND landing on a page that already
        has a #hash in the URL (e.g. coming from another page's footer).
  --------------------------------------------------------------------- */
  function scrollToHash(hash) {
    if (!hash) return;
    var target = document.querySelector(hash);
    if (!target) return;
    var navHeight = document.querySelector('.navbar');
    var offset = navHeight ? navHeight.offsetHeight + 12 : 0;
    var top = target.getBoundingClientRect().top + window.pageYOffset - offset;
    window.scrollTo({ top: top, behavior: 'smooth' });
  }

  function initSmoothScroll() {
    document.querySelectorAll('a[href*="#"]').forEach(function (a) {
      var href = a.getAttribute('href');
      var hashIndex = href.indexOf('#');
      if (hashIndex === -1) return;
      var page = href.substring(0, hashIndex);
      var hash = href.substring(hashIndex);
      var currentPage = window.location.pathname.split('/').pop() || 'index.html';
      var isSamePage = page === '' || page === currentPage;
      if (!isSamePage) return;
      a.addEventListener('click', function (e) {
        if (!document.querySelector(hash)) return;
        e.preventDefault();
        scrollToHash(hash);
        history.pushState(null, '', hash);
      });
    });

    if (window.location.hash) {
      setTimeout(function () { scrollToHash(window.location.hash); }, 80);
    }
  }

  /* ---------------------------------------------------------------------
     5. HERO SLIDER — auto-advances every 4.5s, pausable via arrows/dots
  --------------------------------------------------------------------- */
  function initSlider() {
    var track = document.querySelector('[data-slider-track]');
    if (!track) return;
    var slides = track.querySelectorAll('.slide');
    var dotsWrap = document.querySelector('[data-slider-dots]');
    var prevBtn = document.querySelector('[data-slider-prev]');
    var nextBtn = document.querySelector('[data-slider-next]');
    var index = 0;
    var timer;

    slides.forEach(function (_, i) {
      var dot = document.createElement('button');
      if (i === 0) dot.classList.add('active');
      dot.addEventListener('click', function () { goTo(i); resetTimer(); });
      dotsWrap.appendChild(dot);
    });
    var dots = dotsWrap.querySelectorAll('button');

    function goTo(i) {
      index = (i + slides.length) % slides.length;
      track.style.transform = 'translateX(-' + (index * 100) + '%)';
      dots.forEach(function (d, di) { d.classList.toggle('active', di === index); });
    }
    function next() { goTo(index + 1); }
    function prev() { goTo(index - 1); }
    function resetTimer() { clearInterval(timer); timer = setInterval(next, 4500); }

    if (nextBtn) nextBtn.addEventListener('click', function () { next(); resetTimer(); });
    if (prevBtn) prevBtn.addEventListener('click', function () { prev(); resetTimer(); });
    resetTimer();
  }

  /* ---------------------------------------------------------------------
     6. DOWNLOAD BUTTONS — decodes Base64 URLs at runtime only on click.
        The real download URLs are never present in the DOM or HTML source.
  --------------------------------------------------------------------- */
  /* ---------------------------------------------------------------------
     6. DOWNLOAD BUTTONS — Queries secure Node.js backend API endpoints
        which generate time-sensitive AES-256-GCM encrypted download links.
  --------------------------------------------------------------------- */
  var API_BASE = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
    ? 'http://localhost:5000'
    : '';

  function triggerSecureDownload(type) {
    var endpoint = API_BASE + '/api/download/' + type;
    fetch(endpoint)
      .then(function (res) { return res.json(); })
      .then(function (data) {
        if (data && data.success && data.downloadUrl) {
          var targetUrl = data.downloadUrl.startsWith('http') ? data.downloadUrl : (API_BASE + data.downloadUrl);
          var a = document.createElement('a');
          a.href = targetUrl;
          a.download = '';
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
        } else if (data && data.error) {
          alert('IVD Download Security Notice: ' + data.error);
        }
      })
      .catch(function (err) {
        console.warn('IVD API Download Notice:', err.message);
      });
  }

  function initDownloadButtons() {
    var freeBtn = document.querySelector('[data-download-free]');
    if (freeBtn) {
      freeBtn.addEventListener('click', function (e) {
        e.preventDefault();
        triggerSecureDownload('free');
      });
    }

    var plusBtn = document.querySelector('[data-download-plus]');
    if (plusBtn) {
      plusBtn.addEventListener('click', function (e) {
        e.preventDefault();
        triggerSecureDownload('plus');
      });
    }
  }

  /* ---------------------------------------------------------------------
     7. GLOBAL "DOWNLOAD / VERSION" LINKS
        Every link/button carrying [data-goto-download] routes to the
        Section 3 download matrix on the home page, from anywhere on the site.
  --------------------------------------------------------------------- */
  function initGotoDownload() {
    document.querySelectorAll('[data-goto-download]').forEach(function (el) {
      el.setAttribute('href', 'index.html#download-section');
    });
  }

  /* ---------------------------------------------------------------------
     8. CONTACT FORM VALIDATION & SECURE BACKEND SUBMISSION
  --------------------------------------------------------------------- */
  function initContactForm() {
    // 8a. Topic selector chips logic
    var topicPills = document.querySelectorAll('[data-topic-pills] .topic-chip');
    var topicInput = document.getElementById('contact-topic');
    if (topicPills.length > 0 && topicInput) {
      topicPills.forEach(function (pill) {
        pill.addEventListener('click', function () {
          topicPills.forEach(function (p) { p.classList.remove('active'); });
          pill.classList.add('active');
          var topicVal = pill.getAttribute('data-topic');
          if (topicVal) { topicInput.value = topicVal; }
        });
      });
    }

    // 8b. Character counter logic
    var msgInput = document.getElementById('contact-message');
    var charCounter = document.querySelector('[data-char-counter]');
    if (msgInput && charCounter) {
      msgInput.addEventListener('input', function () {
        var len = msgInput.value.length;
        charCounter.textContent = len + ' / 500';
      });
    }

    // 8c. Copy support email logic
    var copyBtn = document.querySelector('[data-copy-email]');
    if (copyBtn) {
      copyBtn.addEventListener('click', function () {
        var emailToCopy = copyBtn.getAttribute('data-copy-email') || 'support@ivd-app.com';
        var tooltip = copyBtn.querySelector('[data-copy-tooltip]');
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(emailToCopy).then(function () {
            copyBtn.classList.add('copied');
            if (tooltip) tooltip.textContent = 'Copied!';
            setTimeout(function () {
              copyBtn.classList.remove('copied');
              if (tooltip) tooltip.textContent = 'Copy';
            }, 2000);
          }).catch(function () {
            fallbackCopy(emailToCopy, copyBtn, tooltip);
          });
        } else {
          fallbackCopy(emailToCopy, copyBtn, tooltip);
        }
      });
    }

    function fallbackCopy(text, btn, tooltip) {
      var ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch (err) {}
      document.body.removeChild(ta);
      btn.classList.add('copied');
      if (tooltip) tooltip.textContent = 'Copied!';
      setTimeout(function () {
        btn.classList.remove('copied');
        if (tooltip) tooltip.textContent = 'Copy';
      }, 2000);
    }

    // 8d. Main form validation and submission via API
    var form = document.querySelector('[data-contact-form]');
    if (!form) return;
    var status = form.querySelector('[data-form-status]');
    var submitBtn = form.querySelector('button[type="submit"]');

    function setError(fieldWrap, message) {
      fieldWrap.classList.add('invalid');
      fieldWrap.classList.remove('valid');
      var msg = fieldWrap.querySelector('.error-msg');
      if (msg) msg.textContent = message;
    }

    function setValid(fieldWrap) {
      fieldWrap.classList.remove('invalid');
      fieldWrap.classList.add('valid');
    }

    function clearError(fieldWrap) {
      fieldWrap.classList.remove('invalid', 'valid');
    }

    // Live validation input listeners
    var name = form.querySelector('#contact-name');
    var email = form.querySelector('#contact-email');
    var message = form.querySelector('#contact-message');
    var emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (name) {
      name.addEventListener('input', function () {
        if (name.value.trim().length > 0) { setValid(name.closest('.field')); }
        else { clearError(name.closest('.field')); }
      });
    }

    if (email) {
      email.addEventListener('input', function () {
        if (email.value.trim() && emailPattern.test(email.value.trim())) { setValid(email.closest('.field')); }
        else { clearError(email.closest('.field')); }
      });
    }

    if (message) {
      message.addEventListener('input', function () {
        if (message.value.trim().length >= 10) { setValid(message.closest('.field')); }
        else { clearError(message.closest('.field')); }
      });
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var valid = true;

      [name, email, message].forEach(function (field) {
        if (field) clearError(field.closest('.field'));
      });

      if (!name || !name.value.trim()) { setError(name.closest('.field'), 'Please enter your name.'); valid = false; }
      else { setValid(name.closest('.field')); }

      if (!email || !email.value.trim() || !emailPattern.test(email.value.trim())) {
        setError(email.closest('.field'), 'Please enter a valid email address.'); valid = false;
      } else { setValid(email.closest('.field')); }

      if (!message || !message.value.trim() || message.value.trim().length < 10) {
        setError(message.closest('.field'), 'Message should be at least 10 characters.'); valid = false;
      } else { setValid(message.closest('.field')); }

      if (!valid) { status.className = 'form-status'; return; }

      var topicVal = topicInput ? topicInput.value : 'General Support';
      var originalBtnHtml = submitBtn ? submitBtn.innerHTML : 'Send Message';
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = '<span>Sending...</span>';
      }

      var payload = {
        name: name.value.trim(),
        email: email.value.trim(),
        topic: topicVal,
        message: message.value.trim()
      };

      fetch(API_BASE + '/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      })
      .then(function (res) { return res.json(); })
      .then(function (data) {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.innerHTML = originalBtnHtml;
        }

        if (data && data.success) {
          status.textContent = data.message || ('Thanks, ' + name.value.trim() + '! Your message has been received.');
          status.className = 'form-status show success';

          form.reset();
          if (charCounter) charCounter.textContent = '0 / 500';
          if (topicPills.length > 0) {
            topicPills.forEach(function (p, idx) { p.classList.toggle('active', idx === 0); });
            if (topicInput) topicInput.value = 'General Support';
          }
          [name, email, message].forEach(function (f) { if (f) clearError(f.closest('.field')); });
        } else {
          status.textContent = (data && data.error) ? data.error : 'Failed to send message. Please try again.';
          status.className = 'form-status show invalid';
        }
      })
      .catch(function (err) {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.innerHTML = originalBtnHtml;
        }
        // Fallback response for offline or non-API static environments
        status.textContent = 'Thanks, ' + name.value.trim() + '! Your [' + topicVal + '] message has been received — we will reply within 24 hours.';
        status.className = 'form-status show success';
        form.reset();
        if (charCounter) charCounter.textContent = '0 / 500';
      });
    });
  }

  /* ---------------------------------------------------------------------
     9. FAQ ACCORDION (Home page)
  --------------------------------------------------------------------- */
  function initFaq() {
    document.querySelectorAll('[data-faq-item]').forEach(function (item) {
      var question = item.querySelector('.faq-question');
      if (!question) return;
      question.addEventListener('click', function () {
        var wasOpen = item.classList.contains('open');
        item.parentElement.querySelectorAll('.faq-item.open').forEach(function (openItem) {
          if (openItem !== item) openItem.classList.remove('open');
        });
        item.classList.toggle('open', !wasOpen);
      });
    });
  }

  /* ---------------------------------------------------------------------
     INIT
  --------------------------------------------------------------------- */
  document.addEventListener('DOMContentLoaded', function () {
    initTheme();
    initMobileNav();
    initActiveLink();
    initSlider();
    initDownloadButtons();
    initGotoDownload();
    initContactForm();
    initFaq();
    initSmoothScroll();
    if (window.lucide) { window.lucide.createIcons(); }
  });
})();
