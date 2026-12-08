(() => {
  // 1. Desktop Mega-Menu Navigation & Mobile Menu Drawer
  function initNavigation() {
    const nav = document.querySelector('nav[data-testid="cu-navigation"]');
    if (!nav) return;

    const triggers = [...nav.querySelectorAll('[data-cu-dropdown-trigger]')];
    const panels = [...nav.querySelectorAll('[data-cu-dropdown-panel]')];
    let closeTimer = null;

    const closeAllDesktop = () => {
      nav.classList.remove('_activeDropdown_1rayg_61');
      triggers.forEach(btn => btn.setAttribute('aria-expanded', 'false'));
      panels.forEach(panel => {
        panel.hidden = true;
        panel.classList.remove('_curtainDown_1kibj_72');
      });
    };

    const openDesktop = key => {
      if (closeTimer) {
        clearTimeout(closeTimer);
        closeTimer = null;
      }
      const targetPanel = nav.querySelector(`[data-cu-dropdown-panel="${key}"]`);
      const targetBtn = nav.querySelector(`[data-cu-dropdown-trigger="${key}"]`);
      if (!targetPanel || !targetBtn) return;

      nav.classList.add('_activeDropdown_1rayg_61');
      triggers.forEach(btn => btn.setAttribute('aria-expanded', String(btn === targetBtn)));
      panels.forEach(panel => {
        const isMatch = panel === targetPanel;
        panel.hidden = !isMatch;
        if (isMatch) {
          panel.classList.remove('_curtainDown_1kibj_72');
          void panel.offsetWidth;
          panel.classList.add('_curtainDown_1kibj_72');
        } else {
          panel.classList.remove('_curtainDown_1kibj_72');
        }
      });
    };

    triggers.forEach(btn => {
      const key = btn.dataset.cuDropdownTrigger;
      const panel = nav.querySelector(`[data-cu-dropdown-panel="${key}"]`);
      let lastHoverOpenedAt = 0;

      btn.addEventListener('click', e => {
        e.stopPropagation();
        const isOpen = btn.getAttribute('aria-expanded') === 'true';
        if (isOpen && Date.now() - lastHoverOpenedAt < 450) {
          return;
        }
        if (isOpen) closeAllDesktop();
        else openDesktop(key);
      });

      btn.addEventListener('mouseenter', () => {
        if (window.innerWidth >= 900) {
          const wasOpen = btn.getAttribute('aria-expanded') === 'true';
          if (!wasOpen) lastHoverOpenedAt = Date.now();
          openDesktop(key);
        }
      });

      btn.addEventListener('mouseleave', () => {
        closeTimer = setTimeout(closeAllDesktop, 180);
      });

      panel?.addEventListener('mouseenter', () => {
        if (closeTimer) {
          clearTimeout(closeTimer);
          closeTimer = null;
        }
      });

      panel?.addEventListener('mouseleave', () => {
        closeTimer = setTimeout(closeAllDesktop, 180);
      });

      btn.addEventListener('keydown', e => {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          openDesktop(key);
          panel?.querySelector('a')?.focus();
        }
      });
    });

    document.addEventListener('click', e => {
      if (!nav.contains(e.target)) closeAllDesktop();
    });

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') closeAllDesktop();
    });

    // Wire button CTAs in Nav (Get a Demo / Sign Up)
    nav.querySelectorAll('button').forEach(btn => {
      const text = btn.textContent.trim().toLowerCase();
      if (text === 'get a demo') {
        btn.addEventListener('click', () => { window.location.href = '/on-demand-demo/'; });
      } else if (text === 'sign up' && btn.closest('._mobileMenuHeaderButtons_1rayg_288')) {
        btn.addEventListener('click', () => { window.location.href = '/signup'; });
      }
    });

    // Mobile Menu Drawer
    const hamBtn = nav.querySelector('button[aria-label="Open mobile menu"]');
    const backdrop = nav.querySelector('[data-cu-mobile-backdrop]');
    const drawer = nav.querySelector('[data-cu-mobile-drawer]');
    const closeBtn = drawer?.querySelector('button[aria-label="Close mobile menu"]');
    const rootView = drawer?.querySelector('[data-cu-mobile-root]');
    const subViews = drawer ? [...drawer.querySelectorAll('[data-cu-mobile-sub]')] : [];

    const resetMobileSub = () => {
      if (rootView) rootView.hidden = false;
      subViews.forEach(s => { s.hidden = true; });
    };

    const setMobileOpen = open => {
      if (!drawer || !backdrop || !hamBtn) return;
      hamBtn.setAttribute('aria-expanded', String(open));
      drawer.hidden = !open;
      backdrop.hidden = !open;
      document.body.style.overflow = open ? 'hidden' : '';
      if (!open) resetMobileSub();
    };

    hamBtn?.addEventListener('click', () => setMobileOpen(true));
    closeBtn?.addEventListener('click', () => {
      setMobileOpen(false);
      hamBtn?.focus();
    });
    backdrop?.addEventListener('click', () => setMobileOpen(false));

    drawer?.querySelectorAll('[data-cu-mobile-trigger]').forEach(btn => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.cuMobileTrigger;
        const target = drawer.querySelector(`[data-cu-mobile-sub="${key}"]`);
        if (!target) return;
        if (rootView) rootView.hidden = true;
        subViews.forEach(s => { s.hidden = s !== target; });
      });
    });

    subViews.forEach(sub => {
      const backBtn = sub.querySelector('button');
      backBtn?.addEventListener('click', resetMobileSub);
      sub.querySelectorAll('a').forEach(link => {
        link.addEventListener('click', () => setMobileOpen(false));
      });
    });

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && drawer && !drawer.hidden) setMobileOpen(false);
    });

    window.matchMedia('(min-width: 1024px)').addEventListener('change', e => {
      if (e.matches && drawer && !drawer.hidden) setMobileOpen(false);
    });
  }

  // 2. Footer Mobile Accordions
  function initFooterAccordions() {
    const footerNav = document.querySelector('[data-testid="bottom-navigation-nav"]');
    if (!footerNav) return;
    footerNav.querySelectorAll('button._columnTitle_sq22o_143').forEach(btn => {
      btn.addEventListener('click', () => {
        const list = document.getElementById(btn.getAttribute('aria-controls'));
        const isOpen = btn.getAttribute('aria-expanded') === 'true';
        btn.setAttribute('aria-expanded', String(!isOpen));
        btn.classList.toggle('_isOpen_sq22o_194', !isOpen);
        list?.classList.toggle('_isOpen_sq22o_194', !isOpen);
      });
    });
  }

  // 3. Homepage Interactive Features
  function initHomepage() {
    if (!document.querySelector('.CuHome_mainWrapper__QDbpa')) return;

    // Hero Get a Demo button
    document.querySelectorAll('.CuHomeHero4_1_wrapper__Zw0L7 button, .CuHome_mainWrapper__QDbpa button').forEach(btn => {
      const txt = btn.textContent.trim().toLowerCase();
      if (txt === 'get a demo') {
        btn.addEventListener('click', () => { window.location.href = '/on-demand-demo/'; });
      }
    });

    // Teams Tabs (Projects, Marketing, Product & Eng, IT, HR, Leadership)
    const teamsSection = document.querySelector('[data-testid="cu-home-teams-tab"]');
    if (teamsSection) {
      const tabBtns = [...teamsSection.querySelectorAll('.CuHomeTeamsTab4o_tabNavigationButton__PqyEu')];
      const panels = [...teamsSection.querySelectorAll('.CuHomeTeamsTab4o_tabContent__YzEoh')];
      tabBtns.forEach((btn, idx) => {
        btn.addEventListener('click', () => {
          tabBtns.forEach((b, i) => b.classList.toggle('CuHomeTeamsTab4o_tabNavigationButtonActive__Orb2g', i === idx));
          panels.forEach((p, i) => p.classList.toggle('CuHomeTeamsTab4o_tabContentActive__5tOK9', i === idx));
        });
      });
    }

    // Video modal for "Play Video" & Testimonial Cards (DIGGS / FINASTRA / HAWK MEDIA)
    const openVideoModal = (src, title) => {
      const existing = document.querySelector('.cu-video-modal');
      if (existing) existing.remove();
      const modal = document.createElement('div');
      modal.className = 'cu-video-modal';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-label', title || 'Video preview');
      modal.innerHTML = `
        <div class="cu-video-modal-dialog">
          <button type="button" class="cu-video-modal-close" aria-label="Close video">&times;</button>
          <video controls autoplay playsinline src="${src}"></video>
        </div>
      `;
      const close = () => modal.remove();
      modal.querySelector('.cu-video-modal-close').addEventListener('click', close);
      modal.addEventListener('click', e => { if (e.target === modal) close(); });
      document.addEventListener('keydown', function onKey(e) {
        if (e.key === 'Escape') { close(); document.removeEventListener('keydown', onKey); }
      });
      document.body.appendChild(modal);
    };

    document.querySelectorAll('[data-testid="cu-home-video-section-4o"] button').forEach(btn => {
      if (btn.textContent.toLowerCase().includes('play video')) {
        btn.addEventListener('click', () => {
          openVideoModal('/assets/videos/CHAT_IS_BROKEN_V02-ezgif.com-gif-to-mp4-converter.mp4', 'Work is broken — ClickUp');
        });
      }
    });

    document.querySelectorAll('.CuIframe_buttonWrapper__17kKb').forEach(btn => {
      btn.addEventListener('click', () => {
        openVideoModal('/assets/videos/FINASTRA.mp4', 'ClickUp Customer Story');
      });
    });

    // Hero List / Board tabs visual toggle
    const heroVisual = document.querySelector('[data-testid="home-hero-0926"]');
    if (heroVisual) {
      const heroTabs = [...heroVisual.querySelectorAll('.WorkflowTabsCard_tab__cQo01')];
      heroTabs.forEach(tab => {
        tab.removeAttribute('disabled');
        tab.addEventListener('click', () => {
          heroTabs.forEach(t => t.setAttribute('aria-selected', String(t === tab)));
        });
      });
    }
  }

  // 4. Pricing Page Interactive Features
  function initPricingPage() {
    const main = document.querySelector('[data-testid="pricing-content"]');
    if (!main) return;

    // 4a. Monthly / Yearly billing toggle
    const toggleWrap = main.querySelector('[data-testid="pricing-v4-toggle"]');
    const planGrid = main.querySelector('[data-testid="pricing-plan-grid"]');
    const maxCard = main.querySelector('[data-testid="pricing-max-card"]');

    if (toggleWrap && planGrid) {
      const monthlyBtn = toggleWrap.querySelector('button[data-segment-button-clicked="Monthly"]');
      const yearlyBtn = toggleWrap.querySelector('button[data-segment-button-clicked="Yearly"]');
      const cards = [...planGrid.querySelectorAll('article.NewPlansCards_new-plans__card___nMPy')];

      const setBilling = period => {
        const isYearly = period === 'yearly';
        monthlyBtn?.classList.toggle('PricingV4Toggle_active__ELn0c', !isYearly);
        yearlyBtn?.classList.toggle('PricingV4Toggle_active__ELn0c', isYearly);

        // Update Core (index 1), Business (index 2), MAX card
        const core = cards[1];
        if (core) {
          const priceEl = core.querySelector('.NewPlansCards_new-plans__price__YO4T8');
          const delEl = core.querySelector('.NewPlansCards_new-plans__was___LWzO');
          const perEl = core.querySelector('.NewPlansCards_new-plans__period__ymvE5');
          if (priceEl) priceEl.textContent = isYearly ? '$9' : '$12';
          if (delEl) delEl.hidden = !isYearly;
          if (perEl) perEl.textContent = isYearly ? 'user / mo · billed yearly' : 'user / mo · billed monthly';
        }
        const biz = cards[2];
        if (biz) {
          const priceEl = biz.querySelector('.NewPlansCards_new-plans__price__YO4T8');
          const delEl = biz.querySelector('.NewPlansCards_new-plans__was___LWzO');
          const perEl = biz.querySelector('.NewPlansCards_new-plans__period__ymvE5');
          if (priceEl) priceEl.textContent = isYearly ? '$17' : '$25';
          if (delEl) delEl.hidden = !isYearly;
          if (perEl) perEl.textContent = isYearly ? 'user / mo · billed yearly' : 'user / mo · billed monthly';
        }
        if (maxCard) {
          const priceEl = maxCard.querySelector('.NewPlansCards_new-plans__price__YO4T8');
          const delEl = maxCard.querySelector('.NewPlansCards_new-plans__was___LWzO');
          const perEl = maxCard.querySelector('.NewPlansCards_new-plans__period__ymvE5');
          if (priceEl) priceEl.textContent = isYearly ? '$100' : '$120';
          if (delEl) delEl.hidden = !isYearly;
          if (perEl) perEl.textContent = isYearly ? 'user / mo · billed yearly' : 'user / mo · billed monthly';
        }
      };

      monthlyBtn?.addEventListener('click', () => setBilling('monthly'));
      yearlyBtn?.addEventListener('click', () => setBilling('yearly'));
    }

    // 4b. Compare all features toggle
    const compareBtn = main.querySelector('.PricingComparison_toggleButton__qWtLt');
    const compareContent = main.querySelector('.PricingComparison_content__Ldnux');
    if (compareBtn && compareContent) {
      compareBtn.addEventListener('click', () => {
        const isExpanded = compareBtn.getAttribute('aria-expanded') === 'true';
        compareBtn.setAttribute('aria-expanded', String(!isExpanded));
        compareContent.classList.toggle('PricingComparison_contentCollapsed__Cu3O4', isExpanded);
        const chevron = compareBtn.querySelector('.PricingComparison_chevron__vAsnf');
        if (chevron) chevron.style.transform = isExpanded ? '' : 'rotate(180deg)';
      });
    }

    // 4c. Pricing wire button CTAs (Contact Sales, Book a demo, Get credits, Get started, Contact us)
    main.querySelectorAll('button').forEach(btn => {
      if (btn.closest('[data-testid="roi-calculator"]') || btn.closest('[data-testid="pricing-v4-faq"]') || btn.closest('[data-testid="pricing-v4-toggle"]') || btn.classList.contains('PricingComparison_toggleButton__qWtLt')) return;
      const txt = btn.textContent.trim().toLowerCase();
      if (txt.includes('contact sales')) {
        btn.addEventListener('click', () => { window.location.href = '/contact/contact-sales/'; });
      } else if (txt.includes('book a demo')) {
        btn.addEventListener('click', () => { window.location.href = '/on-demand-demo/'; });
      } else if (txt.includes('get credits') || txt.includes('get started')) {
        btn.addEventListener('click', () => { window.location.href = '/signup'; });
      }
    });

    // 4d. ROI Calculator
    const roi = main.querySelector('[data-testid="roi-calculator"]');
    if (roi) {
      const tiles = [...roi.querySelectorAll('button.RoiCalculator_tile__jrWie')];
      const slider = roi.querySelector('input.RoiCalculator_rangeSlider__cfdPZ');
      const peopleEl = roi.querySelector('.RoiCalculator_rangeValue__IwRb9');
      const planRadios = [...roi.querySelectorAll('.RoiCalculator_planOption__VA9uh')];
      const planPill = roi.querySelector('.RoiCalculator_planPill__4UkBf');
      const appListEl = roi.querySelector('.RoiCalculator_appCostList__DKpjv');
      const totalEl = roi.querySelector('.RoiCalculator_totalValueV5__FLrxN');
      const cuDescEl = roi.querySelector('.RoiCalculator_clickupDescriptionV5__wVrsZ p');
      const savingsNumEl = roi.querySelector('.RoiCalculator_appsTitleSavings__KHogT');
      const savingsDescEl = roi.querySelector('.RoiCalculator_costSavingsTextV5__GRL3e p');

      let selectedPlan = 'Business';
      let planRate = 17;

      const parseTile = btn => {
        const label = btn.getAttribute('aria-label') || '';
        const [namePart, pricePart] = label.split('@');
        const name = (namePart || '').trim();
        const priceMatch = (pricePart || '').match(/\$([\d.]+)/);
        const price = priceMatch ? parseFloat(priceMatch[1]) : 0;
        return { name, price };
      };

      // Map slider 0..1000 cleanly to 1..1000 people (matching 730 -> 500)
      const sliderToPeople = val => {
        const v = Number(val);
        if (v <= 0) return 1;
        if (v === 730) return 500;
        if (v < 730) return Math.max(1, Math.round(Math.pow(v / 730, 1.5) * 500));
        return Math.round(500 + ((v - 730) / 270) * 500);
      };

      const recalc = () => {
        const people = sliderToPeople(slider?.value ?? 730);
        const pct = slider ? ((Number(slider.value) / Number(slider.max || 1000)) * 100).toFixed(1) : '73';
        if (slider) {
          slider.style.setProperty('--range-progress', `${pct}%`);
          slider.setAttribute('aria-valuetext', `${people} people`);
        }
        if (peopleEl) peopleEl.textContent = `${people.toLocaleString()} people`;

        const activeApps = tiles.filter(t => t.getAttribute('aria-pressed') === 'true').map(parseTile);
        if (appListEl) {
          appListEl.innerHTML = activeApps.map(a =>
            `<li class="RoiCalculator_appCostRow__sZPMs"><span class="text-md">${a.name}</span><span class="text-md">$${a.price % 1 === 0 ? a.price : a.price.toFixed(2)} / user</span></li>`
          ).join('');
        }

        const monthlyPerUser = activeApps.reduce((sum, a) => sum + a.price, 0);
        const currentAnnual = Math.round(monthlyPerUser * 12 * people);
        const cuAnnual = Math.round(planRate * 12 * people);
        const savings = Math.max(0, currentAnnual - cuAnnual);

        if (totalEl) totalEl.textContent = `$${currentAnnual.toLocaleString()} /year`;
        if (cuDescEl) cuDescEl.textContent = `ClickUp ${selectedPlan} for ${people.toLocaleString()} users = $${cuAnnual.toLocaleString()} / year`;
        if (savingsNumEl) savingsNumEl.textContent = `$${savings.toLocaleString()}`;
        if (savingsDescEl) savingsDescEl.textContent = `ClickUp can save a ${people.toLocaleString()} person company $${savings.toLocaleString()} per year compared to the non-enterprise price of your apps.`;
      };

      tiles.forEach(tile => {
        tile.addEventListener('click', () => {
          const pressed = tile.getAttribute('aria-pressed') === 'true';
          tile.setAttribute('aria-pressed', String(!pressed));
          recalc();
        });
      });

      slider?.addEventListener('input', recalc);

      planRadios.forEach((radio, idx) => {
        radio.addEventListener('click', () => {
          planRadios.forEach((r, i) => {
            r.setAttribute('aria-checked', String(i === idx));
            r.tabIndex = i === idx ? 0 : -1;
          });
          selectedPlan = idx === 0 ? 'Core' : 'Business';
          planRate = idx === 0 ? 9 : 17;
          if (planPill) {
            planPill.style.transform = idx === 0 ? 'translateX(0px)' : 'translateX(82px)';
            planPill.style.width = idx === 0 ? '82px' : '112px';
          }
          recalc();
        });
      });

      roi.querySelector('.RoiCalculator_cta__xc5q7')?.addEventListener('click', () => {
        window.location.href = '/contact/contact-sales/';
      });
    }

    // 4e. FAQ Accordion & Load More
    const faq = main.querySelector('[data-testid="pricing-v4-faq"]');
    if (faq) {
      faq.querySelector('.PricingV4FAQ_contactButton__TVyhT')?.addEventListener('click', () => {
        window.location.href = '/contact/contact-sales/';
      });

      const items = [...faq.querySelectorAll('.PricingV4FAQ_faqItem__6LkIx')];
      items.forEach(item => {
        const btn = item.querySelector('.PricingV4FAQ_faqQuestion__eKOr6');
        const ans = document.getElementById(btn?.getAttribute('aria-controls'));
        if (!btn || !ans) return;
        // Initialize hidden state based on open class
        const initOpen = item.classList.contains('PricingV4FAQ_faqItemOpen__SXbez');
        ans.hidden = !initOpen;

        btn.addEventListener('click', () => {
          const isOpen = btn.getAttribute('aria-expanded') === 'true';
          btn.setAttribute('aria-expanded', String(!isOpen));
          item.classList.toggle('PricingV4FAQ_faqItemOpen__SXbez', !isOpen);
          ans.hidden = isOpen;
        });
      });

      const loadMoreBtn = [...faq.querySelectorAll('button')].find(b => b.textContent.trim().toLowerCase().includes('load more'));
      if (loadMoreBtn) {
        loadMoreBtn.addEventListener('click', () => {
          items.forEach(item => item.removeAttribute('hidden'));
          loadMoreBtn.hidden = true;
        });
      }
    }
  }

  // 5. Enterprise Page Interactive Features
  function initEnterprisePage() {
    const ent = document.getElementById('ent-port');
    if (!ent) return;

    // 5a. Solution Workflow Tabs
    const tabList = ent.querySelector('#wfTabs');
    const panels = [...ent.querySelectorAll('[data-ent-wf-panel]')];
    if (tabList && panels.length) {
      const tabs = [...tabList.querySelectorAll('[role="tab"]')];
      const activateTab = idx => {
        tabs.forEach((t, i) => {
          t.setAttribute('aria-selected', String(i === idx));
          t.tabIndex = i === idx ? 0 : -1;
        });
        panels.forEach((p, i) => {
          p.hidden = i !== idx;
        });
      };
      tabs.forEach((tab, idx) => {
        tab.addEventListener('click', () => activateTab(idx));
        tab.addEventListener('keydown', e => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
          e.preventDefault();
          const next = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : (idx + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
          activateTab(next);
          tabs[next].focus();
        });
      });
    }

    // 5b. Proof Carousel
    const carousel = ent.querySelector('[data-carousel]');
    if (carousel) {
      const track = carousel.querySelector('.carousel__track');
      const slides = [...carousel.querySelectorAll('.slide')];
      const prevBtn = carousel.querySelector('button[data-dir="-1"]');
      const nextBtn = carousel.querySelector('button[data-dir="1"]');
      let activeIndex = 0;

      const goTo = idx => {
        activeIndex = (idx + slides.length) % slides.length;
        slides.forEach((s, i) => s.classList.toggle('is-on', i === activeIndex));
        if (track && slides[activeIndex]) {
          track.scrollTo({
            left: slides[activeIndex].offsetLeft - track.offsetLeft,
            behavior: 'smooth'
          });
        }
      };

      prevBtn?.addEventListener('click', () => goTo(activeIndex - 1));
      nextBtn?.addEventListener('click', () => goTo(activeIndex + 1));
    }

    // 5c. "Every system you run on, connected." category tags
    const sysTags = [...ent.querySelectorAll('.sys-tags i')];
    if (sysTags.length) {
      sysTags[0].classList.add('is-active');
      sysTags.forEach(tag => {
        tag.addEventListener('click', () => {
          sysTags.forEach(t => t.classList.remove('is-active'));
          tag.classList.add('is-active');
        });
      });
    }
  }

  // 6. Contact Sales Form Validation & Local Confirmation
  function initContactSales() {
    const form = document.getElementById('mktoForm_1006');
    if (!form) return;
    const successEl = form.querySelector('[data-cu-contact-success]');

    const clearFieldError = field => {
      field.classList.remove('cu-invalid');
      const wrap = field.closest('.mktoFieldWrap') || field.parentElement;
      wrap?.querySelector('.cu-contact-field-error')?.remove();
    };

    const setFieldError = (field, message) => {
      clearFieldError(field);
      field.classList.add('cu-invalid');
      const wrap = field.closest('.mktoFieldWrap') || field.parentElement;
      if (wrap) {
        const msg = document.createElement('div');
        msg.className = 'cu-contact-field-error';
        msg.textContent = message;
        wrap.appendChild(msg);
      }
    };

    const validateField = field => {
      if (!field || field.type === 'hidden') return true;
      const row = field.closest('.mktoFormRow');
      if (row && getComputedStyle(row).display === 'none') return true;
      const isReq = field.classList.contains('mktoRequired') || field.getAttribute('aria-required') === 'true';
      const val = (field.value || '').trim();
      if (isReq && !val) {
        setFieldError(field, 'This field is required.');
        return false;
      }
      if (field.type === 'email' && val && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)) {
        setFieldError(field, 'Must be valid email. example@yourdomain.com');
        return false;
      }
      clearFieldError(field);
      return true;
    };

    form.querySelectorAll('input, select, textarea').forEach(field => {
      field.addEventListener('blur', () => validateField(field));
      field.addEventListener('input', () => { if (field.classList.contains('cu-invalid')) validateField(field); });
      field.addEventListener('change', () => { if (field.classList.contains('cu-invalid')) validateField(field); });
    });

    form.addEventListener('submit', e => {
      e.preventDefault();
      const fields = [...form.querySelectorAll('input, select, textarea')];
      const results = fields.map(validateField);
      if (results.includes(false)) {
        if (successEl) successEl.hidden = true;
        fields.find(f => f.classList.contains('cu-invalid'))?.focus();
        return;
      }
      if (successEl) {
        successEl.hidden = false;
        successEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    });
  }

  // 7. Brain² Page Interactive Features (/brain)
  function initBrainPage() {
    const brain = document.querySelector('[data-testid="brain-2"]');
    if (!brain) return;

    // 7a. ICP Role Tabs
    const icp = brain.querySelector('[data-testid="brain-2-icp-stories"]');
    if (icp) {
      const tabs = [...icp.querySelectorAll('[role="tab"]')];
      const panels = [...icp.querySelectorAll('[role="tabpanel"]')];
      tabs.forEach(tab => {
        tab.addEventListener('click', () => {
          const targetId = tab.getAttribute('aria-controls');
          tabs.forEach(t => {
            const active = t === tab;
            t.setAttribute('aria-selected', String(active));
            t.tabIndex = active ? 0 : -1;
            t.classList.toggle('Brain2IcpStories_tabActive__V46q0', active);
          });
          panels.forEach(p => {
            p.hidden = p.id !== targetId;
          });
        });
      });
    }

    // 7b. Brain2 FAQ Accordions
    const faq = brain.querySelector('[data-testid="brain-2-faq"]');
    if (faq) {
      faq.querySelectorAll('.Brain2Faq_question__V62Hy').forEach(btn => {
        btn.addEventListener('click', () => {
          const item = btn.closest('.Brain2Faq_item__mrGYs');
          const ans = item?.querySelector('.Brain2Faq_answer___iEWu');
          const icon = btn.querySelector('.Brain2Faq_icon___J_2N');
          const isOpen = btn.getAttribute('aria-expanded') === 'true';
          btn.setAttribute('aria-expanded', String(!isOpen));
          icon?.classList.toggle('Brain2Faq_iconOpen__AyJQU', !isOpen);
          ans?.classList.toggle('Brain2Faq_answerHidden__I6qRc', isOpen);
        });
      });
    }
  }

  // 8. Brain Super Agents Page Interactive Features (/brain/agents)
  function initAgentsPage() {
    const shell = document.querySelector('.SuperAgentsV2_navShell__YLU3p');
    if (!shell) return;
    const scope = document;

    // Capability cards selection
    const cards = [...scope.querySelectorAll('._card_1yjnk_58')];
    cards.forEach(card => {
      card.addEventListener('click', () => {
        cards.forEach(c => c.classList.remove('_active_1yjnk_124'));
        card.classList.add('_active_1yjnk_124');
      });
    });

    // AgentCarousel prev/next track scroll
    const carousel = scope.querySelector('.AgentCarousel_agentCarousel__4YEm_');
    if (carousel) {
      const track = carousel.querySelector('[data-carousel-track="true"]');
      const navBtns = [...carousel.querySelectorAll('.AgentCarousel_navButtons__msJTj .AgentCarousel_navBtn__d8pBQ')];
      const prevBtn = navBtns[0];
      const nextBtn = navBtns[1];
      let offset = 0;
      const updateCarousel = () => {
        if (!track) return;
        const maxOffset = Math.max(0, track.scrollWidth - track.parentElement.clientWidth);
        offset = Math.max(0, Math.min(offset, maxOffset));
        track.style.transition = 'transform 0.35s cubic-bezier(0.22, 1, 0.36, 1)';
        track.style.transform = `translate3d(-${offset}px, 0, 0)`;
        if (prevBtn) {
          prevBtn.disabled = offset <= 0;
          prevBtn.classList.toggle('AgentCarousel_disabled__Y_TX3', offset <= 0);
        }
        if (nextBtn) {
          nextBtn.disabled = offset >= maxOffset;
          nextBtn.classList.toggle('AgentCarousel_disabled__Y_TX3', offset >= maxOffset);
        }
      };
      if (nextBtn) {
        nextBtn.disabled = false;
        nextBtn.classList.remove('AgentCarousel_disabled__Y_TX3');
        nextBtn.addEventListener('click', () => { offset += 360; updateCarousel(); });
      }
      prevBtn?.addEventListener('click', () => { offset -= 360; updateCarousel(); });
    }

    // Agents FAQ accordions
    const faq = scope.querySelector('[data-testid="ui-faq"]');
    if (faq) {
      faq.querySelectorAll('._accordionTrigger_1aucs_67').forEach(btn => {
        const panel = document.getElementById(btn.getAttribute('aria-controls'));
        if (panel) {
          const initOpen = btn.getAttribute('aria-expanded') === 'true';
          panel.hidden = !initOpen;
          panel.setAttribute('data-state', initOpen ? 'open' : 'closed');
          panel.setAttribute('aria-hidden', String(!initOpen));
        }
        btn.addEventListener('click', () => {
          const isOpen = btn.getAttribute('aria-expanded') === 'true';
          btn.setAttribute('aria-expanded', String(!isOpen));
          btn.setAttribute('data-state', isOpen ? 'closed' : 'open');
          const item = btn.closest('._accordionItem_1aucs_62');
          if (item) item.setAttribute('data-state', isOpen ? 'closed' : 'open');
          if (panel) {
            panel.hidden = isOpen;
            panel.setAttribute('data-state', isOpen ? 'closed' : 'open');
            panel.setAttribute('aria-hidden', String(isOpen));
          }
        });
      });
    }
  }

  // 9. Brain Artifacts Page Interactive Features (/brain/artifacts)
  function initArtifactsPage() {
    const art = document.querySelector('[data-testid="brain-artifacts"]');
    if (!art) return;

    const promptBtns = [...art.querySelectorAll('.ArtifactsWorkspaceHero_prompt__QgjfD')];
    promptBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        promptBtns.forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
      });
    });

    const timelineBtns = [...art.querySelectorAll('.tw-tl-step')];
    timelineBtns.forEach((btn, idx) => {
      btn.addEventListener('click', () => {
        timelineBtns.forEach((b, i) => b.setAttribute('data-state', i === idx ? 'active' : (i < idx ? 'done' : 'pending')));
      });
    });

    const faq = art.querySelector('[data-testid="artifacts-faq"]');
    if (faq) {
      faq.querySelectorAll('.ArtifactsFaq_question__PbCD0').forEach(btn => {
        btn.addEventListener('click', () => {
          const panel = document.getElementById(btn.getAttribute('aria-controls'));
          const isOpen = btn.getAttribute('aria-expanded') === 'true';
          btn.setAttribute('aria-expanded', String(!isOpen));
          if (panel) panel.hidden = isOpen;
        });
      });
    }
  }

  // 10. Brain Skills Page 3D Carousel (/brain/skills)
  function initSkillsPage() {
    const skills = document.querySelector('.BrainSkills_root__lppg_');
    if (!skills) return;

    const cards = [...skills.querySelectorAll('.SkillsExamples_card__gLiQm')];
    const dots = [...skills.querySelectorAll('.SkillsExamples_dot__XNuoy')];
    const prevBtn = skills.querySelector('.SkillsExamples_arrow__jAa4S[aria-label*="Previous"], .SkillsExamples_arrow__jAa4S[data-segment-button-clicked*="Previous"]');
    const nextBtn = skills.querySelector('.SkillsExamples_arrow__jAa4S[aria-label*="Next"], .SkillsExamples_arrow__jAa4S[data-segment-button-clicked*="Next"]');
    if (!cards.length) return;

    let active = 2;
    const total = cards.length;

    const renderCarousel = () => {
      cards.forEach((card, i) => {
        let offset = i - active;
        if (offset > Math.floor(total / 2)) offset -= total;
        if (offset < -Math.floor(total / 2)) offset += total;
        const abs = Math.abs(offset);
        const tx = offset * 310;
        const tz = -abs * 140;
        const ry = offset === 0 ? 0 : (offset < 0 ? 50 : -50);
        const sc = Math.max(0.7, 1 - abs * 0.1);
        card.style.transform = `translateX(${tx}px) translateZ(${tz}px) rotateY(${ry}deg) scale(${sc})`;
        card.style.opacity = abs <= 2 ? '1' : '0';
        card.style.zIndex = String(100 - abs);
        card.style.pointerEvents = abs <= 1 ? 'auto' : 'none';
      });
      dots.forEach((dot, i) => dot.setAttribute('aria-current', String(i === active)));
    };

    cards.forEach((card, i) => {
      card.querySelector('.SkillsExamples_cardHit__f4WjN')?.addEventListener('click', () => {
        active = i;
        renderCarousel();
      });
    });
    dots.forEach((dot, i) => {
      dot.addEventListener('click', () => {
        active = i;
        renderCarousel();
      });
    });
    prevBtn?.addEventListener('click', () => { active = (active - 1 + total) % total; renderCarousel(); });
    nextBtn?.addEventListener('click', () => { active = (active + 1) % total; renderCarousel(); });
    renderCarousel();
  }

  /* ---------- Shared Accordion Helper (v4/v5 Radix & _accordionTrigger_) ---------- */
  function bindSharedAccordions() {
    const resolvePanel = btn => {
      const panelId = btn.getAttribute('aria-controls');
      if (panelId) return document.getElementById(panelId);
      const id = btn.getAttribute('id');
      if (id) {
        const byLabel = document.querySelector(`[aria-labelledby="${id}"]`);
        if (byLabel) return byLabel;
      }
      return btn.parentElement?.nextElementSibling || null;
    };
    const accTriggers = document.querySelectorAll(
      '._accordionTrigger_1aucs_67[aria-controls], [data-testid="ui-accordion-trigger"]'
    );
    accTriggers.forEach(btn => {
      if (btn.dataset.cuAccBound) return;
      btn.dataset.cuAccBound = 'true';
      btn.addEventListener('click', () => {
        const panel = resolvePanel(btn);
        const expanded = btn.getAttribute('aria-expanded') === 'true';
        const next = !expanded;
        btn.setAttribute('aria-expanded', String(next));
        btn.setAttribute('data-state', next ? 'open' : 'closed');
        if (btn.parentElement && btn.parentElement.hasAttribute('data-state')) {
          btn.parentElement.setAttribute('data-state', next ? 'open' : 'closed');
        }
        if (panel) {
          panel.setAttribute('data-state', next ? 'open' : 'closed');
          if (panel.hasAttribute('aria-hidden')) panel.setAttribute('aria-hidden', String(!next));
          if (next) {
            panel.removeAttribute('hidden');
            panel.style.display = '';
          } else {
            panel.setAttribute('hidden', '');
          }
        }
      });
    });
    document.querySelectorAll('[data-testid="ui-accordion-trigger"][aria-expanded="false"]').forEach(btn => {
      const panel = resolvePanel(btn);
      if (panel) panel.setAttribute('hidden', '');
    });
  }

  /* ---------- New 8 Pages Interactive Behaviors ---------- */
  function initPages8() {
    const is8Page = document.querySelector(
      '.brain-cloud-agents-page, .BrainAutopilotAgents_wrapper__GEIFm, .BrainSubagents_page__hLgY1, .BrainWorkflows_landingApp__2vAEq, .BrainBrowserAutomation_page__ShfPP, .solutions-process-miner, #custom-apps-port, body.is-hub-themed'
    );
    if (!is8Page) return;

    // 1. Auto-play background loop videos on Subagents, Browser Automation, Process Miner
    document.querySelectorAll('video').forEach(v => {
      v.muted = true;
      v.loop = true;
      v.playsInline = true;
      v.play().catch(() => {});
    });

    // 2. FAQ / Radix / ClickUp v4 & v5 Accordions
    bindSharedAccordions();

    // 3. Agent Workflows (/brain/workflows/)
    const wfRoot = document.querySelector('[data-testid="brain-workflows"]');
    if (wfRoot) {
      // Team tabs (Marketing / Product / Sales / Support)
      const wfTabButtons = wfRoot.querySelectorAll('.awf-gal [role="tab"]');
      const wfPanels = wfRoot.querySelectorAll('.awf-gal [data-wf-panel]');
      wfTabButtons.forEach(tab => {
        tab.addEventListener('click', () => {
          const targetLabel = (tab.textContent || '').trim();
          wfTabButtons.forEach(t => {
            t.setAttribute('aria-selected', String(t === tab));
            t.tabIndex = t === tab ? 0 : -1;
          });
          wfPanels.forEach(p => {
            if (p.getAttribute('data-wf-panel') === targetLabel) {
              p.removeAttribute('hidden');
            } else {
              p.setAttribute('hidden', '');
            }
          });
        });
      });

      // Storyboard step ticks (Choose how it starts / Hand the thinking to AI / etc.)
      const sbTicks = Array.from(wfRoot.querySelectorAll('.awf-sb__tick'));
      const sbCopies = Array.from(wfRoot.querySelectorAll('.awf-sb__copy'));
      const sbNodes = Array.from(wfRoot.querySelectorAll('.awf-sb__node'));
      const sbFrame = wfRoot.querySelector('.awf-sb__frame');
      const sbFill = wfRoot.querySelector('.awf-sb__fill');
      const sbTones = ['#E4E2EA', '#B38CFF', '#6FC499', '#0091FF', '#FF7A1A'];
      const setSbStep = idx => {
        if (idx < 0 || idx >= sbCopies.length) return;
        sbTicks.forEach((t, i) => {
          t.classList.toggle('is-on', i === idx);
          if (i === idx) t.setAttribute('aria-current', 'step');
          else t.removeAttribute('aria-current');
        });
        sbCopies.forEach((c, i) => {
          c.classList.toggle('is-on', i === idx);
          c.classList.toggle('is-before', i < idx);
          c.setAttribute('aria-hidden', String(i !== idx));
        });
        sbNodes.forEach((n, i) => {
          n.classList.toggle('is-lit', i === idx);
          n.classList.toggle('is-muted', i !== idx);
        });
        if (sbFrame && sbTones[idx]) sbFrame.style.setProperty('--sb-tone', sbTones[idx]);
        if (sbFill && sbTicks.length > 1) {
          sbFill.style.transform = `scaleY(${idx / (sbTicks.length - 1)})`;
        }
      };
      sbTicks.forEach((tick, idx) => {
        tick.style.cursor = 'pointer';
        tick.addEventListener('click', () => setSbStep(idx));
      });

      // Human-in-the-loop approval buttons
      wfRoot.querySelectorAll('.awf-hitl button, .awf-stage__run').forEach(btn => {
        btn.addEventListener('click', () => {
          btn.classList.add('is-pressed');
          setTimeout(() => btn.classList.remove('is-pressed'), 280);
        });
      });
    }

    // 4. Custom Apps (/brain/custom-apps/) modal preview on 10 app cards
    const caRoot = document.getElementById('custom-apps-port');
    const caModal = document.getElementById('custom-apps-modal');
    if (caRoot && caModal) {
      const caCards = Array.from(caRoot.querySelectorAll('.hl-rail-card[aria-haspopup="dialog"]'));
      let caIdx = 0;
      const openCaModal = idx => {
        caIdx = (idx + caCards.length) % caCards.length;
        const card = caCards[caIdx];
        if (!card) return;
        const img = card.querySelector('.hl-rail-poster');
        const kindSpans = card.querySelectorAll('.hl-rail-kind-row span');
        const title = card.querySelector('.hl-rail-title')?.textContent?.trim() || 'Custom App';
        const spec = card.querySelector('.hl-rail-spec')?.textContent?.trim() || '';
        const cutSpans = card.querySelectorAll('.hl-rail-cut span');
        const modalImg = caModal.querySelector('#cam-img');
        caModal.querySelector('#cam-title').textContent = title;
        caModal.querySelector('#cam-kind').textContent = Array.from(kindSpans).map(s => s.textContent.trim()).join(' · ');
        caModal.querySelector('#cam-spec').textContent = spec;
        caModal.querySelector('#cam-cut').textContent = cutSpans.length ? `Cut from: ${cutSpans[cutSpans.length - 1].textContent.trim()}` : '';
        if (modalImg && img) {
          modalImg.src = img.getAttribute('src') || '';
          modalImg.alt = img.getAttribute('alt') || title;
        }
        caModal.removeAttribute('hidden');
        document.body.style.overflow = 'hidden';
      };
      const closeCaModal = () => {
        caModal.setAttribute('hidden', '');
        document.body.style.overflow = '';
      };
      caCards.forEach((card, i) => card.addEventListener('click', () => openCaModal(i)));
      caModal.querySelector('[data-cam-close]')?.addEventListener('click', closeCaModal);
      caModal.querySelector('[data-cam-prev]')?.addEventListener('click', () => openCaModal(caIdx - 1));
      caModal.querySelector('[data-cam-next]')?.addEventListener('click', () => openCaModal(caIdx + 1));
      caModal.addEventListener('click', e => { if (e.target === caModal || e.target.classList.contains('cam-body')) closeCaModal(); });
      document.addEventListener('keydown', e => {
        if (caModal.hasAttribute('hidden')) return;
        if (e.key === 'Escape') closeCaModal();
        if (e.key === 'ArrowRight') openCaModal(caIdx + 1);
        if (e.key === 'ArrowLeft') openCaModal(caIdx - 1);
      });
    }

    // 5. ClickUp Developer Docs (/docs/connect-an-ai-assistant-to-clickups-mcp-server/)
    if (document.body.classList.contains('is-hub-themed')) {
      const copyText = text => {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          return navigator.clipboard.writeText(text).catch(() => {});
        }
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); } catch {}
        ta.remove();
        return Promise.resolve();
      };

      // Code copy buttons inside inline/code blocks
      document.querySelectorAll('.rdmd-code-copy').forEach(btn => {
        btn.addEventListener('click', () => {
          const codeEl = btn.closest('pre, .rdmd-code, div')?.querySelector('code, pre');
          const txt = codeEl ? codeEl.textContent : 'https://mcp.clickup.com/mcp';
          copyText(txt);
          btn.setAttribute('data-copied', 'true');
          setTimeout(() => btn.removeAttribute('data-copied'), 1600);
        });
      });

      // "Copy Page" buttons
      Array.from(document.querySelectorAll('button')).filter(b => /Copy Page/i.test(b.textContent || '')).forEach(copyPageBtn => {
        copyPageBtn.setAttribute('data-docs-copy-page', 'true');
        const labelSpan = copyPageBtn.querySelector('span:last-child') || copyPageBtn;
        const origText = labelSpan.textContent;
        copyPageBtn.addEventListener('click', () => {
          const art = document.querySelector('article.rm-Article');
          copyText(art ? art.innerText.trim() : document.title);
          labelSpan.textContent = 'Copied!';
          setTimeout(() => { labelSpan.textContent = origText; }, 1600);
        });
      });

      // Theme toggle (light/dark)
      document.querySelectorAll('button[class*="ThemeToggle"]').forEach(btn => {
        btn.addEventListener('click', () => {
          const rootEl = document.documentElement;
          const next = rootEl.getAttribute('data-color-mode') === 'dark' ? 'light' : 'dark';
          rootEl.setAttribute('data-color-mode', next);
        });
      });

      // Sidebar collapse/expand section groups
      document.querySelectorAll('nav.rm-Sidebar button[aria-expanded]').forEach(btn => {
        btn.addEventListener('click', () => {
          const exp = btn.getAttribute('aria-expanded') === 'true';
          btn.setAttribute('aria-expanded', String(!exp));
        });
      });

      // Right "On This Page" ToC smooth scroll
      document.querySelectorAll('nav.rm-ToC a[href^="#"]').forEach(a => {
        a.addEventListener('click', e => {
          const targetId = a.getAttribute('href').slice(1);
          const target = document.getElementById(targetId) || document.querySelector(`[id="${targetId}"]`);
          if (target) {
            e.preventDefault();
            target.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        });
      });

      // Search modal (⌘K / Search button)
      const searchBtn = document.querySelector('.rm-SearchToggle');
      const searchModal = document.getElementById('docs-search-modal');
      const searchInput = document.getElementById('docs-search-input');
      const searchResults = document.getElementById('docs-search-results');
      if (searchModal && searchInput && searchResults) {
        const tocItems = Array.from(document.querySelectorAll('article.rm-Article h1, article.rm-Article h2, article.rm-Article h3')).map(h => ({
          title: h.textContent.trim(),
          id: h.id || h.querySelector('[id]')?.id || '',
        })).filter(x => x.title);

        const renderResults = q => {
          const filtered = tocItems.filter(it => !q || it.title.toLowerCase().includes(q.toLowerCase()));
          searchResults.innerHTML = filtered.slice(0, 10).map(it =>
            `<li><a href="#${it.id}"><span>${it.title}</span><span style="color:#71717a">§</span></a></li>`
          ).join('') || '<li style="padding:12px;color:#71717a;">No matching sections</li>';
          searchResults.querySelectorAll('a').forEach(link => {
            link.addEventListener('click', () => searchModal.setAttribute('hidden', ''));
          });
        };
        const openSearch = () => {
          searchModal.removeAttribute('hidden');
          renderResults('');
          setTimeout(() => searchInput.focus(), 30);
        };
        document.querySelectorAll('.rm-SearchToggle').forEach(btn => btn.addEventListener('click', openSearch));
        searchInput.addEventListener('input', () => renderResults(searchInput.value));
        searchModal.addEventListener('click', e => { if (e.target === searchModal) searchModal.setAttribute('hidden', ''); });
        document.addEventListener('keydown', e => {
          if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
            e.preventDefault();
            openSearch();
          } else if (e.key === 'Escape' && !searchModal.hasAttribute('hidden')) {
            searchModal.setAttribute('hidden', '');
          }
        });
      }
    }
  }

  /* ---------- New 10 Pages + State of AI Interactive Behaviors ---------- */
  function initPages10() {
    const is10Page = document.querySelector(
      '.brain-max-control, .BrainAiNotetaker_wrapper__zJDWj, .BrainVoiceScenes_scenes__rpJ_W, #bis-port, .landing-main, .BrainSearch_wrapper__mp0av, .BrainProjects_page__aKY8b, .CreativeStudio_page__uxP_Z, .cu-labs-page, .workgeistPage'
    );
    if (!is10Page) return;

    // 1. Auto-play background videos silently on Brain MAX & Creative Studio
    document.querySelectorAll('video').forEach(v => {
      v.muted = true;
      v.loop = true;
      v.playsInline = true;
      v.play().catch(() => {});
    });

    // 2. Shared FAQ / Radix accordion toggles for Brain Voice, Brain in Slack, Projects, Labs, Context Engine
    bindSharedAccordions();

    // 3. Brain in Slack: Pause/Resume animation button
    const bisPort = document.getElementById('bis-port');
    if (bisPort) {
      const pauseBtn = Array.from(bisPort.querySelectorAll('button')).find(b => /Pause animation/i.test(b.textContent || ''));
      pauseBtn?.addEventListener('click', () => {
        const paused = bisPort.classList.toggle('bis-paused');
        pauseBtn.textContent = paused ? 'Resume animation' : 'Pause animation';
        pauseBtn.setAttribute('aria-pressed', String(paused));
      });
    }

    // 4. Creative Studio: Aspect ratio selector buttons & media stage switcher
    const csRoot = document.querySelector('[data-testid="creative-studio"]');
    if (csRoot) {
      const ratioBtns = Array.from(csRoot.querySelectorAll('button')).filter(b => /^(16:9|9:16|1:1|4:5|21:9)$/.test((b.textContent || '').trim()));
      const previewFrame = csRoot.querySelector('[class*="ar-stage"], [class*="aspect"], video.fx-video')?.parentElement || csRoot.querySelector('.ar-frame');
      ratioBtns.forEach(btn => {
        btn.addEventListener('click', () => {
          ratioBtns.forEach(b => {
            b.setAttribute('aria-pressed', String(b === btn));
            b.classList.toggle('is-active', b === btn);
          });
          if (previewFrame) {
            const val = btn.textContent.trim().replace(':', ' / ');
            previewFrame.style.aspectRatio = val;
          }
        });
      });
    }

    // 5. ClickUp Labs: Interactive Turn-off-effects, Alpha/Beta tier switches & Feedback confirm
    const labsRoot = document.querySelector('.cu-labs-page');
    if (labsRoot) {
      labsRoot.querySelectorAll('button[role="switch"]').forEach(sw => {
        sw.addEventListener('click', () => {
          const checked = sw.getAttribute('aria-checked') === 'true';
          const next = !checked;
          sw.setAttribute('aria-checked', String(next));
          sw.setAttribute('data-state', next ? 'checked' : 'unchecked');
          if (/effect/i.test(sw.closest('section, div')?.textContent || '')) {
            labsRoot.classList.toggle('labs-calm', next);
          }
        });
      });
    }

    // 6. Context Engine: Render static point-cloud brain constellation on hero canvas
    const ceCanvas = document.querySelector('.landing-main canvas._canvas_ack9w_13');
    if (ceCanvas && ceCanvas.getContext) {
      const ctx = ceCanvas.getContext('2d');
      const w = ceCanvas.width || 521;
      const h = ceCanvas.height || 521;
      ctx.clearRect(0, 0, w, h);
      const cx = w * 0.5;
      const cy = h * 0.48;
      let seed = 42;
      const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
      for (let i = 0; i < 1650; i++) {
        const a = rand() * Math.PI * 2;
        const rBase = Math.pow(rand(), 0.55);
        // Brain-like two-hemisphere silhouette with stem
        const rx = w * 0.36 * (1 + 0.08 * Math.cos(a * 3));
        const ry = h * 0.28 * (1 + 0.1 * Math.sin(a * 2));
        const indent = Math.abs(Math.cos(a)) < 0.18 && Math.sin(a) > 0 ? 0.82 : 1;
        const px = cx + Math.cos(a) * rx * rBase * indent;
        const py = cy + Math.sin(a) * ry * rBase * indent + (Math.sin(a) > 0.65 && Math.abs(Math.cos(a)) < 0.28 ? h * 0.05 : 0);
        const bright = rand();
        ctx.fillStyle = bright > 0.88 ? 'rgba(255,255,255,0.9)' : bright > 0.45 ? 'rgba(212,212,216,0.55)' : 'rgba(113,113,122,0.35)';
        const sz = bright > 0.92 ? 2.1 : 1.3;
        ctx.beginPath();
        ctx.arc(px, py, sz, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  /* ---------- 22 Feature Pages + Subpages Interactive Behaviors ---------- */
  function initFeaturePages22() {
    const isF22 = document.querySelector('.V3Layout_wrapper__NS50P, .Chat_wrapper__ua6IF, #sheets-port, #cu-local-notepad');
    if (!isF22) return;

    // 1. Silent looping auto-play videos & FAQ accordions
    document.querySelectorAll('video').forEach(v => {
      v.muted = true;
      v.loop = true;
      v.playsInline = true;
      v.play().catch(() => {});
    });
    bindSharedAccordions();

    // 2. Notepad accordion triggers (._trigger_36zu8_204)
    document.querySelectorAll('._trigger_36zu8_204').forEach(btn => {
      if (btn.dataset.f22Bound) return;
      btn.dataset.f22Bound = 'true';
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('aria-expanded') !== 'true';
        btn.setAttribute('aria-expanded', String(next));
        btn.setAttribute('data-state', next ? 'open' : 'closed');
        const panel = btn.nextElementSibling;
        if (panel) {
          panel.setAttribute('data-state', next ? 'open' : 'closed');
          if (next) panel.removeAttribute('hidden');
          else panel.setAttribute('hidden', '');
        }
      });
    });

    // 4. CuTabGroup2ColumnV3 tab groups (Views: List/Board/Calendar, Sprints: Burnup/Flow/Velocity)
    document.querySelectorAll('.CuTabGroup2ColumnV3_tabRoot__VU2pJ').forEach(root => {
      const triggers = Array.from(root.querySelectorAll('.CuTabGroup2ColumnV3_tabsTrigger__QvEa3, [role="tab"]'));
      const panels = Array.from(root.querySelectorAll('[role="tabpanel"]'));
      triggers.forEach((btn, idx) => {
        btn.addEventListener('click', () => {
          triggers.forEach(t => {
            const active = t === btn;
            t.setAttribute('aria-selected', String(active));
            t.classList.toggle('CuTabGroup2ColumnV3_tabsTriggerActive___6Pxx', active);
          });
          panels.forEach((p, pidx) => {
            const show = pidx === idx;
            p.style.display = show ? '' : 'none';
            if (show) p.removeAttribute('hidden');
            else p.setAttribute('hidden', '');
          });
        });
      });
      const tabList = root.querySelector('.CuTabGroup2ColumnV3_tabList__vnLaN');
      root.querySelector('.CuTabGroup2ColumnV3_scrollButtonLeft__Qv5qg')?.addEventListener('click', () => {
        tabList?.scrollBy({ left: -240, behavior: 'smooth' });
      });
      root.querySelector('.CuTabGroup2ColumnV3_scrollButtonRight__31KPi')?.addEventListener('click', () => {
        tabList?.scrollBy({ left: 240, behavior: 'smooth' });
      });
    });

    // 5. SectionWithNav tabs (Views switcher: Mind Map, Gantt, etc.)
    document.querySelectorAll('.SectionWithNav_navListItemBtn__DQkzW').forEach(btn => {
      btn.addEventListener('click', () => {
        const container = btn.closest('section, div[data-id], .SectionWithNav_wrapper__') || btn.parentElement?.parentElement;
        if (!container) return;
        container.querySelectorAll('.SectionWithNav_navListItemBtn__DQkzW').forEach(b => {
          const active = b === btn;
          b.classList.toggle('CuButtonV5_tab-active__cS__Z', active);
          b.classList.toggle('CuButtonV5_tab__a8lnz', !active);
          b.setAttribute('aria-pressed', String(active));
        });
      });
    });

    // 6. Chat Broken-to-Fixed tabs
    const chatTabs = Array.from(document.querySelectorAll('.ChatBrokenToFixed_tabButton__6LRL9'));
    chatTabs.forEach(btn => {
      btn.addEventListener('click', () => {
        chatTabs.forEach(b => {
          const active = b === btn;
          b.classList.toggle('ChatBrokenToFixed_active__1Rqv8', active);
          b.setAttribute('aria-pressed', String(active));
        });
      });
    });

    // 7. Carousel pagination buttons (Forms, Calendar, SyncUp sliders)
    document.querySelectorAll('._carouselControls_8kj1w_198').forEach(ctrl => {
      const dots = Array.from(ctrl.querySelectorAll('._carouselButton_8kj1w_212'));
      dots.forEach((dot, idx) => {
        dot.addEventListener('click', () => {
          dots.forEach((d, di) => {
            d.classList.toggle('_carouselButtonActive_8kj1w_235', di === idx);
            d.setAttribute('aria-pressed', String(di === idx));
          });
        });
      });
    });

    // 8. Sheets page controls (#sheets-port Pause animations + editable cells)
    const sheetsPort = document.getElementById('sheets-port');
    if (sheetsPort) {
      const pauseBtn = Array.from(sheetsPort.querySelectorAll('button')).find(b => /Pause animation/i.test(b.textContent || ''));
      pauseBtn?.addEventListener('click', () => {
        const paused = sheetsPort.classList.toggle('bis-paused');
        pauseBtn.textContent = paused ? 'Resume animations' : 'Pause animations';
        pauseBtn.setAttribute('aria-pressed', String(paused));
      });
      sheetsPort.querySelectorAll('.sh-editable-cell button, .sh-editable-cell').forEach(cell => {
        cell.addEventListener('click', () => {
          sheetsPort.querySelectorAll('.is-cell-active').forEach(el => el.classList.remove('is-cell-active'));
          cell.classList.add('is-cell-active');
        });
      });
    }

    // 9. Local video preview cards (replacing external Wistia/YouTube iframes)
    document.querySelectorAll('.cu-local-video-card').forEach(card => {
      card.addEventListener('click', () => {
        card.classList.toggle('is-preview-active');
      });
    });

    // 10. Standalone CTA buttons -> local /signup/ navigation
    document.querySelectorAll('button._button_sazky_38, button.ChatButton_button__HL_85, button.get-started-btn, button._trigger_36zu8_204[aria-haspopup], #sheets-port button').forEach(btn => {
      const txt = (btn.textContent || '').trim();
      if (/^(Get started|Get Started|Get started\. It's FREE|Try ClickUp|Open Sheets|Open Notepad)/i.test(txt) && !btn.closest('a')) {
        btn.addEventListener('click', () => {
          window.location.href = '/signup';
        });
      }
    });

    // 11. Free Online Notepad local interactive scratchpad (/free-tools/online-notepad/)
    const pad = document.getElementById('cu-local-notepad');
    if (pad) {
      try {
        const saved = localStorage.getItem('cu_online_notepad');
        if (saved) pad.value = saved;
      } catch {}
      pad.addEventListener('input', () => {
        try { localStorage.setItem('cu_online_notepad', pad.value); } catch {}
      });
      document.getElementById('cu-pad-add-check')?.addEventListener('click', () => {
        pad.value += (pad.value && !pad.value.endsWith('\n') ? '\n' : '') + '[ ] ';
        pad.dispatchEvent(new Event('input'));
        pad.focus();
      });
    }
  }

  function initDownloadPage() {
    const dl = document.querySelector('[data-testid="download"]');
    if (!dl) return;
    dl.querySelectorAll('a[href*="/download/#"]').forEach(link => {
      link.addEventListener('click', e => {
        e.preventDefault();
        const target = (link.getAttribute('href') || '').split('#')[1] || 'desktop';
        let toast = document.getElementById('cu-dl-toast');
        if (!toast) {
          toast = document.createElement('div');
          toast.id = 'cu-dl-toast';
          toast.setAttribute('role', 'status');
          toast.style.cssText = 'position:fixed;bottom:24px;right:24px;z-index:9999;background:#111;color:#fff;padding:12px 18px;border-radius:12px;font:600 14px/1.4 Inter,sans-serif;box-shadow:0 12px 32px rgba(0,0,0,.25);max-width:340px;';
          document.body.appendChild(toast);
        }
        toast.textContent = `Local preview: ${target.toUpperCase()} installer selected (offline mode).`;
        toast.hidden = false;
        clearTimeout(toast._t);
        toast._t = setTimeout(() => { toast.hidden = true; }, 3200);
      });
    });
  }

  function initHelpPortal() {
    const input = document.getElementById('cu-help-search');
    const catalog = document.querySelector('[data-help-catalog]');
    if (!input || !catalog) return;
    const cards = [...catalog.querySelectorAll('[data-help-item]')];
    const countEl = document.getElementById('cu-help-count');
    input.addEventListener('input', () => {
      const q = input.value.trim().toLowerCase();
      let shown = 0;
      cards.forEach(card => {
        const hay = `${card.getAttribute('data-help-item') || ''} ${card.textContent || ''}`.toLowerCase();
        const match = !q || hay.includes(q);
        card.hidden = !match;
        if (match) shown++;
      });
      if (countEl) countEl.textContent = `${shown} ${shown === 1 ? 'category' : 'categories'}`;
    });
  }

  function initScrollReveals() {
    const revealSelectors = [
      '.cmp-reveal',
      '[data-reveal]',
      '.Reveal_reveal__P0sGq',
      '.Brain2HeroFinal_plItem__ULSp4',
      '.Brain2HeroFinal_plLink__KotsY',
      '.AgentCarousel_carouselCard__kfTd9',
      '.DownloadBrainMaxCardGrid_cardImage__64eyJ',
      '.CTAVibe_ctaVibe__5fxKv',
      '.post-dark-section .hover-3d-card',
      '.post-dark-section .super-agent-card-image',
      '[data-testid="brain-2-social-proof"] ._logoListItem_nk8qp_122._animated_nk8qp_177',
      '[data-testid="pricing-v4-client-logos"] ._logoListItem_nk8qp_122._animated_nk8qp_177',
      '.rv',
      '.f4-reveal',
      '.f2-reveal',
      '.article-transition.is-waiting',
      '.carousel__item'
    ];
    const targets = new Set(document.querySelectorAll(revealSelectors.join(',')));

    // Also detect any large visible-sized sections stuck at opacity: 0
    document.querySelectorAll('section, article, [class*="reveal" i], [class*="animate" i], [class*="fade" i]').forEach(el => {
      const st = getComputedStyle(el);
      if (st.opacity === '0' && st.display !== 'none' && st.visibility !== 'hidden') {
        const r = el.getBoundingClientRect();
        if (r.width > 80 && r.height > 30) targets.add(el);
      }
    });

    const revealEl = el => {
      el.classList.remove('is-waiting');
      el.classList.add('is-in', 'cu-revealed');
      if (el.hasAttribute('data-reveal')) el.setAttribute('data-in', 'true');
      el.querySelectorAll('[data-rise], [data-pop], [data-grow]').forEach(ch => ch.classList.add('cu-revealed'));
    };

    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver(entries => {
        entries.forEach(entry => {
          if (entry.isIntersecting) {
            revealEl(entry.target);
            io.unobserve(entry.target);
          }
        });
      }, { threshold: 0.02, rootMargin: '80px 0px 80px 0px' });

      targets.forEach(el => {
        const r = el.getBoundingClientRect();
        if (r.top < window.innerHeight * 1.1) revealEl(el);
        else io.observe(el);
      });
    } else {
      targets.forEach(revealEl);
    }

    // Safety net: ensure no element remains permanently stuck invisible
    setTimeout(() => {
      targets.forEach(el => {
        if (getComputedStyle(el).opacity === '0') revealEl(el);
      });
    }, 250);
  }

  function initLocalVideos() {
    const videos = [...document.querySelectorAll('video')];
    if (!videos.length) return;
    videos.forEach(v => {
      let changed = false;
      v.querySelectorAll('source[data-src]').forEach(s => {
        if (!s.getAttribute('src')) {
          s.setAttribute('src', s.getAttribute('data-src'));
          changed = true;
        }
      });
      if (v.getAttribute('preload') === 'none') {
        v.setAttribute('preload', 'metadata');
        changed = true;
      }
      if (v.hasAttribute('autoplay')) {
        v.muted = true;
        v.playsInline = true;
      }
      if (changed) {
        try { v.load(); } catch {}
      }
    });

    if ('IntersectionObserver' in window) {
      const vio = new IntersectionObserver(entries => {
        entries.forEach(entry => {
          const v = entry.target;
          if (!v.hasAttribute('autoplay')) return;
          if (entry.isIntersecting) v.play().catch(() => {});
          else v.pause();
        });
      }, { threshold: 0.1 });
      videos.forEach(v => {
        if (v.hasAttribute('autoplay')) {
          v.play().catch(() => {});
          vio.observe(v);
        }
      });
    }
  }

  function initCodeCopy() {
    document.querySelectorAll('button[aria-label*="copy" i], button[class*="Copy"], .CodeTabs button').forEach(btn => {
      if (btn.dataset.cuCopyBound) return;
      btn.dataset.cuCopyBound = '1';
      btn.addEventListener('click', () => {
        const pre = btn.closest('pre, [class*="Code"], [class*="code"]')?.querySelector('code, pre');
        const text = pre ? pre.textContent.trim() : '';
        if (!text) return;
        navigator.clipboard?.writeText(text).catch(() => {});
        const orig = btn.textContent;
        if (orig && orig.trim().length <= 16) {
          btn.textContent = 'Copied!';
          setTimeout(() => { btn.textContent = orig; }, 1600);
        }
      });
    });
  }

  function initGenericTabsAndAccordions() {
    // Generic FAQ accordions not already bound
    document.querySelectorAll('button[aria-controls][aria-expanded]').forEach(btn => {
      if (btn.closest('[data-site-header], [data-testid="bottom-navigation"]') || btn.dataset.cuAccBound) return;
      const targetId = btn.getAttribute('aria-controls');
      const panel = targetId ? document.getElementById(targetId) : null;
      if (!panel || btn.getAttribute('role') === 'tab') return;
      btn.dataset.cuAccBound = '1';
      btn.addEventListener('click', () => {
        const expanded = btn.getAttribute('aria-expanded') === 'true';
        btn.setAttribute('aria-expanded', String(!expanded));
        panel.hidden = expanded;
      });
    });
  }

  function initTemplatesCenter() {
    const rootEl = document.querySelector('.cu-templates-page');
    if (!rootEl) return;

    // 1. Live search filtering on template cards + prevent external/404 form submit
    const searchInput = rootEl.querySelector('input[type="search"], input[placeholder*="Search" i], input[aria-label*="Search" i]');
    const searchForm = searchInput ? searchInput.closest('form') : null;
    if (searchInput) {
      const cardBoxes = [...new Set([
        ...rootEl.querySelectorAll('.template-center__card, article, [class*="template-card" i]')
      ])];
      const applyFilter = () => {
        const q = searchInput.value.trim().toLowerCase();
        cardBoxes.forEach(box => {
          const hay = (box.textContent || '').toLowerCase();
          box.style.display = !q || hay.includes(q) ? '' : 'none';
        });
      };
      searchInput.addEventListener('input', applyFilter);
      if (searchForm) {
        searchForm.addEventListener('submit', ev => {
          ev.preventDefault();
          applyFilter();
          const firstVisible = cardBoxes.find(b => b.style.display !== 'none');
          if (firstVisible) firstVisible.scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
      }
    }

    // 1b. Gallery carousel prev/next buttons
    rootEl.querySelectorAll('.template-center__section, section').forEach(sec => {
      const gallery = sec.querySelector('[data-gallery]');
      if (!gallery) return;
      const prevBtn = sec.querySelector('[data-gallery-prev]');
      const nextBtn = sec.querySelector('[data-gallery-next]');
      const step = () => Math.max(320, Math.round(gallery.clientWidth * 0.75));
      if (prevBtn) prevBtn.addEventListener('click', () => gallery.scrollBy({ left: -step(), behavior: 'smooth' }));
      if (nextBtn) nextBtn.addEventListener('click', () => gallery.scrollBy({ left: step(), behavior: 'smooth' }));
    });

    // 2. Local "Use Template" / "Get free template" interactive modal
    function openTemplateModal(tplTitle, imgSrc) {
      let modal = document.getElementById('cu-tpl-modal');
      if (!modal) {
        modal = document.createElement('div');
        modal.id = 'cu-tpl-modal';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.style.cssText = 'position:fixed;inset:0;z-index:100001;display:none;align-items:center;justify-content:center;padding:24px;background:rgba(15,16,24,.72);backdrop-filter:blur(6px);';
        modal.innerHTML = `<div style="background:#fff;color:#202020;border-radius:20px;max-width:480px;width:100%;padding:28px;box-shadow:0 24px 64px rgba(0,0,0,.3);font-family:Inter,'Plus Jakarta Sans',sans-serif;position:relative;">
          <button type="button" data-tpl-close aria-label="Close" style="position:absolute;top:14px;right:14px;width:34px;height:34px;border-radius:999px;border:0;background:#f3f4f6;color:#202020;font-size:18px;cursor:pointer;">×</button>
          <div style="display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;background:#efe7ff;color:#6d28d9;font-size:12px;font-weight:700;margin-bottom:12px;">ClickUp Template Ready</div>
          <h3 id="cu-tpl-modal-title" style="margin:0 0 8px;font-size:22px;font-weight:700;line-height:1.25;"></h3>
          <p style="margin:0 0 16px;font-size:14px;color:#5b616e;line-height:1.5;">Pre-configured with ClickUp views, custom statuses, and fields. Continue to your local ClickUp workspace to add this template.</p>
          <img id="cu-tpl-modal-img" alt="" style="width:100%;max-height:180px;object-fit:cover;border-radius:12px;border:1px solid #e5e7eb;margin-bottom:18px;display:none;">
          <div style="display:flex;gap:10px;flex-wrap:wrap;">
            <a href="/signup" style="flex:1;min-width:160px;display:inline-flex;align-items:center;justify-content:center;padding:12px 18px;border-radius:10px;background:linear-gradient(90deg,#3b82f6,#7c3aed,#ec4899);color:#fff;font-weight:700;font-size:14px;text-decoration:none;">Add to Workspace →</a>
            <button type="button" data-tpl-close style="padding:12px 16px;border-radius:10px;border:1px solid #d1d5db;background:#fff;color:#202020;font-weight:600;font-size:14px;cursor:pointer;">Keep Browsing</button>
          </div>
        </div>`;
        document.body.appendChild(modal);
        modal.addEventListener('click', ev => {
          if (ev.target === modal || ev.target.closest('[data-tpl-close]')) {
            modal.style.display = 'none';
            modal.hidden = true;
          }
        });
      }
      const titleEl = modal.querySelector('#cu-tpl-modal-title');
      const imgEl = modal.querySelector('#cu-tpl-modal-img');
      if (titleEl) titleEl.textContent = tplTitle || document.querySelector('h1')?.textContent?.trim() || 'ClickUp Template';
      if (imgEl) {
        if (imgSrc) { imgEl.src = imgSrc; imgEl.style.display = 'block'; }
        else imgEl.style.display = 'none';
      }
      modal.hidden = false;
      modal.style.display = 'flex';
    }

    rootEl.addEventListener('click', e => {
      const calloutBtn = e.target.closest('.template-callout__button');
      if (calloutBtn && rootEl.contains(calloutBtn)) {
        e.preventDefault();
        window.location.href = '/signup';
        return;
      }
      const btn = e.target.closest('[data-cu-use-template], a, button');
      if (!btn || !rootEl.contains(btn)) return;
      const label = (btn.textContent || '').trim();
      const isUseCta = btn.hasAttribute('data-cu-use-template') || /^(get free template|use template|add template|try this template)$/i.test(label);
      if (!isUseCta) return;
      e.preventDefault();
      const previewImg = rootEl.querySelector('main img, picture img')?.getAttribute('src') || '';
      openTemplateModal(btn.getAttribute('data-cu-use-template') || document.querySelector('h1')?.textContent?.trim(), previewImg);
    });
  }

  function initArtifactsEcosystem() {
    // A. Depth 2-4 Ecosystem pages (.cu-artifacts-eco-page)
    const ecoRoot = document.querySelector('.cu-artifacts-eco-page');
    if (ecoRoot) {
      // Live card search filter
      const filterInput = ecoRoot.querySelector('[data-art-filter-input]');
      if (filterInput) {
        const cards = [...ecoRoot.querySelectorAll('[data-art-card]')];
        filterInput.addEventListener('input', () => {
          const q = filterInput.value.trim().toLowerCase();
          cards.forEach(c => {
            const hay = (c.getAttribute('data-art-search') || c.textContent || '').toLowerCase();
            c.style.display = !q || hay.includes(q) ? '' : 'none';
          });
        });
      }
      // Viewport switcher (Desktop / Tablet / Mobile)
      const vpControls = ecoRoot.querySelector('[data-art-viewport-controls]');
      const liveFrame = ecoRoot.querySelector('[data-art-live-frame]');
      if (vpControls && liveFrame) {
        const btns = [...vpControls.querySelectorAll('[data-art-vp]')];
        btns.forEach(btn => {
          btn.addEventListener('click', () => {
            btns.forEach(b => b.classList.toggle('is-active', b === btn));
            liveFrame.style.width = btn.getAttribute('data-art-vp') || '100%';
          });
        });
      }
      // Depth 4 Remix Studio regenerate simulation
      const remixBtn = ecoRoot.querySelector('[data-art-remix-run]');
      const remixStatus = ecoRoot.querySelector('[data-art-remix-status]');
      const remixPrompt = ecoRoot.querySelector('[data-art-remix-prompt]');
      if (remixBtn && liveFrame) {
        remixBtn.addEventListener('click', () => {
          const promptVal = (remixPrompt?.value || '').trim();
          if (remixStatus) remixStatus.textContent = 'ClickUp Brain² is regenerating Artifact from your prompt...';
          liveFrame.style.opacity = '0.45';
          setTimeout(() => {
            liveFrame.src = liveFrame.getAttribute('src');
            liveFrame.style.opacity = '1';
            if (remixStatus) remixStatus.textContent = promptVal
              ? `Updated preview with prompt: "${promptVal.slice(0, 72)}${promptVal.length > 72 ? '…' : ''}"`
              : 'Preview refreshed with connected ClickUp workspace context.';
          }, 420);
        });
      }
    }

    // B. Depth 1 /brain/artifacts/ live interactive ArtifactViewer modal backed by /assets/artifacts-demos/catalog.json
    const gallery = document.querySelector('[data-testid="artifacts-gallery"], #real-builds');
    if (gallery) {
      let catalogPromise = null;
      const loadCatalog = () => {
        if (!catalogPromise) {
          catalogPromise = fetch('/assets/artifacts-demos/catalog.json')
            .then(r => r.ok ? r.json() : [])
            .catch(() => []);
        }
        return catalogPromise;
      };
      let currentList = [];
      let currentIdx = 0;

      function ensureViewerModal() {
        let modal = document.getElementById('cu-art-viewer-modal');
        if (modal) return modal;
        modal = document.createElement('div');
        modal.id = 'cu-art-viewer-modal';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.style.cssText = 'position:fixed;inset:0;z-index:100002;display:none;align-items:center;justify-content:center;padding:20px;background:rgba(6,6,10,.84);backdrop-filter:blur(10px);font-family:"Plus Jakarta Sans",Inter,sans-serif;';
        modal.innerHTML = `<div style="background:#111218;color:#f4f4f6;border:1px solid rgba(255,255,255,.14);border-radius:20px;max-width:1180px;width:100%;max-height:92vh;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 32px 80px rgba(0,0,0,.65);">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 20px;border-bottom:1px solid rgba(255,255,255,.1);background:#161822;">
            <div style="min-width:0;">
              <span id="cu-av-cat" style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.07em;color:#c084fc;"></span>
              <h3 id="cu-av-title" style="margin:2px 0 0;font-size:18px;font-weight:700;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"></h3>
            </div>
            <div style="display:flex;align-items:center;gap:8px;flex-shrink:0;">
              <button type="button" data-av-prev aria-label="Previous artifact" style="height:34px;padding:0 12px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);color:#fff;font-size:13px;font-weight:600;cursor:pointer;">← Prev</button>
              <button type="button" data-av-next aria-label="Next artifact" style="height:34px;padding:0 12px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);color:#fff;font-size:13px;font-weight:600;cursor:pointer;">Next →</button>
              <a id="cu-av-detail" href="/brain/artifacts/gallery/" style="height:34px;padding:0 14px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.08);color:#fff;font-size:13px;font-weight:600;text-decoration:none;display:inline-flex;align-items:center;">Open Page</a>
              <a id="cu-av-remix" href="/brain/artifacts/activate/" style="height:34px;padding:0 14px;border-radius:8px;background:linear-gradient(135deg,#c04be8,#7c3aed,#3b82f6);color:#fff;font-size:13px;font-weight:700;text-decoration:none;display:inline-flex;align-items:center;">Remix →</a>
              <button type="button" data-av-close aria-label="Close artifact viewer" style="width:34px;height:34px;border-radius:999px;border:0;background:rgba(255,255,255,.12);color:#fff;font-size:18px;cursor:pointer;">×</button>
            </div>
          </div>
          <iframe id="cu-av-frame" title="Interactive ClickUp Artifact" style="width:100%;height:68vh;min-height:420px;border:0;background:#0e0f14;"></iframe>
          <div style="padding:12px 20px;border-top:1px solid rgba(255,255,255,.08);display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;background:#13141c;font-size:13px;color:#a1a7b8;">
            <span id="cu-av-prompt" style="max-width:760px;"></span>
            <a href="/brain/artifacts/gallery/" style="color:#c084fc;font-weight:600;text-decoration:none;">Browse all 26 Artifacts →</a>
          </div>
        </div>`;
        document.body.appendChild(modal);
        modal.addEventListener('click', ev => {
          if (ev.target === modal || ev.target.closest('[data-av-close]')) {
            modal.style.display = 'none';
            document.body.style.overflow = '';
          } else if (ev.target.closest('[data-av-prev]') && currentList.length) {
            currentIdx = (currentIdx - 1 + currentList.length) % currentList.length;
            renderArtifactAt(currentIdx);
          } else if (ev.target.closest('[data-av-next]') && currentList.length) {
            currentIdx = (currentIdx + 1) % currentList.length;
            renderArtifactAt(currentIdx);
          }
        });
        document.addEventListener('keydown', ev => {
          if (ev.key === 'Escape' && modal.style.display === 'flex') {
            modal.style.display = 'none';
            document.body.style.overflow = '';
          }
        });
        return modal;
      }

      function renderArtifactAt(idx) {
        const item = currentList[idx];
        if (!item) return;
        const modal = ensureViewerModal();
        modal.querySelector('#cu-av-cat').textContent = `${item.groupLabel} · ${item.category}`;
        modal.querySelector('#cu-av-title').textContent = item.title;
        modal.querySelector('#cu-av-frame').src = item.demoUrl;
        modal.querySelector('#cu-av-detail').href = item.detailRoute;
        modal.querySelector('#cu-av-remix').href = item.remixRoute;
        modal.querySelector('#cu-av-prompt').textContent = `Prompt: "${item.prompt}"`;
        modal.style.display = 'flex';
        document.body.style.overflow = 'hidden';
      }

      gallery.addEventListener('click', async e => {
        const cardBtn = e.target.closest('button, a');
        if (!cardBtn || !gallery.contains(cardBtn)) return;
        const txt = (cardBtn.textContent || '').trim().toLowerCase();
        if (!txt || /^(back|close|get started)$/.test(txt)) return;
        const list = await loadCatalog();
        if (!list.length) return;
        const idx = list.findIndex(item => txt.includes(item.title.toLowerCase()));
        if (idx >= 0) {
          e.preventDefault();
          e.stopPropagation();
          currentList = list;
          currentIdx = idx;
          renderArtifactAt(idx);
        }
      });
    }
  }

  function initBlogHub() {
    const blogRoot = document.querySelector('.cu-blog-ssr-page');
    if (!blogRoot) return;

    // Helper toast for newsletter signup & social share copy
    function showBlogToast(msg) {
      let toast = document.getElementById('cu-blog-toast');
      if (!toast) {
        toast = document.createElement('div');
        toast.id = 'cu-blog-toast';
        toast.setAttribute('role', 'status');
        toast.style.cssText = 'position:fixed;bottom:24px;right:24px;z-index:100003;padding:13px 18px;border-radius:12px;background:#111111;color:#ffffff;font-family:"Plus Jakarta Sans",Inter,sans-serif;font-size:14px;font-weight:600;box-shadow:0 16px 40px rgba(0,0,0,.28);border:1px solid rgba(255,255,255,.12);transition:opacity .2s ease;';
        document.body.appendChild(toast);
      }
      toast.textContent = msg;
      toast.style.opacity = '1';
      toast.style.display = 'block';
      clearTimeout(toast._t);
      toast._t = setTimeout(() => { toast.style.opacity = '0'; setTimeout(() => { toast.style.display = 'none'; }, 220); }, 2800);
    }

    // 1. Live blog search filtering (never submits externally or 404s)
    const searchInputs = [...blogRoot.querySelectorAll('input[type="search"], input[name="s"], .search-input input, input[placeholder*="Search" i]')];
    const cards = [...new Set([...blogRoot.querySelectorAll('article, .post-card, .article-card, [class*="blog-card" i], [class*="post-item" i]')])];
    searchInputs.forEach(inp => {
      const form = inp.closest('form');
      const filterCards = () => {
        const q = inp.value.trim().toLowerCase();
        if (!cards.length) return;
        cards.forEach(c => {
          const hay = (c.textContent || '').toLowerCase();
          c.style.display = !q || hay.includes(q) ? '' : 'none';
        });
      };
      inp.addEventListener('input', filterCards);
      form?.addEventListener('submit', ev => {
        ev.preventDefault();
        filterCards();
        const first = cards.find(c => c.style.display !== 'none');
        if (first) first.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    });

    // 2. Newsletter subscription forms -> local confirmation toast
    blogRoot.querySelectorAll('form').forEach(form => {
      if (form.querySelector('input[type="search"], input[name="s"]')) return;
      if (!form.querySelector('input[type="email"], input[placeholder*="email" i]')) return;
      form.addEventListener('submit', ev => {
        ev.preventDefault();
        const emailInp = form.querySelector('input[type="email"], input[placeholder*="email" i]');
        const val = (emailInp?.value || '').trim();
        if (!val || !val.includes('@')) {
          showBlogToast('Please enter a valid work email address.');
          emailInp?.focus();
          return;
        }
        if (emailInp) emailInp.value = '';
        showBlogToast('Subscribed to WriteClick — the ClickUp Blog Newsletter!');
      });
    });

    // 3. Local share button copy toast
    blogRoot.addEventListener('click', ev => {
      const share = ev.target.closest('[data-blog-share], a[href="#share-article"]');
      if (!share) return;
      ev.preventDefault();
      if (navigator.clipboard) navigator.clipboard.writeText(window.location.href).catch(() => {});
      showBlogToast('Article link copied to clipboard!');
    });

    // 4. Sticky Table of Contents smooth scroll + active heading highlight
    const tocLinks = [...blogRoot.querySelectorAll('[class*="toc" i] a[href^="#"], .table-of-contents a[href^="#"], aside nav a[href^="#"]')];
    if (tocLinks.length) {
      const targets = tocLinks.map(a => {
        const id = decodeURIComponent((a.getAttribute('href') || '').slice(1));
        return { a, el: id ? document.getElementById(id) : null };
      }).filter(x => x.el);
      tocLinks.forEach(a => {
        a.addEventListener('click', ev => {
          const id = decodeURIComponent((a.getAttribute('href') || '').slice(1));
          const target = id ? document.getElementById(id) : null;
          if (target) {
            ev.preventDefault();
            target.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        });
      });
      if (targets.length) {
        const onScroll = () => {
          const y = window.scrollY + 140;
          let active = targets[0];
          for (const t of targets) {
            if (t.el.getBoundingClientRect().top + window.scrollY <= y) active = t;
          }
          targets.forEach(t => t.a.classList.toggle('is-active', t === active));
        };
        window.addEventListener('scroll', onScroll, { passive: true });
        onScroll();
      }
    }

    // 5. Blog category / Recent vs Popular tab toggle
    blogRoot.querySelectorAll('[role="tab"], .cu-blog-tab, [data-tab]').forEach(tab => {
      tab.addEventListener('click', () => {
        const group = tab.parentElement;
        if (!group) return;
        group.querySelectorAll('[role="tab"], .cu-blog-tab, [data-tab]').forEach(t => {
          const on = t === tab;
          t.setAttribute('aria-selected', String(on));
          t.classList.toggle('is-active', on);
        });
      });
    });
  }

  initNavigation();
  initFooterAccordions();
  initHomepage();
  initPricingPage();
  initEnterprisePage();
  initContactSales();
  initDownloadPage();
  initHelpPortal();
  initBrainPage();
  initAgentsPage();
  initArtifactsPage();
  initArtifactsEcosystem();
  initBlogHub();
  initSkillsPage();
  initPages8();
  initPages10();
  initFeaturePages22();
  initTemplatesCenter();
  initScrollReveals();
  initLocalVideos();
  initCodeCopy();
  function initSignupEmailCapture() {
    const goToSignup = (rawEmail) => {
      const email = String(rawEmail || '').trim();
      const target = email ? '/signup?email=' + encodeURIComponent(email) : '/signup';
      window.location.href = target;
    };

    document.querySelectorAll('.email-collector').forEach((box) => {
      const inp = box.querySelector('[data-input-landing-page], input[type="email"]');
      const err = box.querySelector('[data-error-landing-page]');
      const btn = box.querySelector('[data-submit-landing-page], button');
      if (!inp || !btn) return;
      const submit = (ev) => {
        if (ev) ev.preventDefault();
        const val = (inp.value || '').trim();
        if (val && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)) {
          if (err) err.style.display = 'block';
          inp.focus();
          return;
        }
        if (err) err.style.display = 'none';
        goToSignup(val);
      };
      btn.addEventListener('click', submit);
      inp.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') submit(ev);
      });
    });

    document.querySelectorAll('form').forEach((form) => {
      if (form.classList.contains('mktoForm') || form.hasAttribute('data-demo-form')) return;
      if (form.closest('[data-blog-hub]')) return;
      if (form.querySelector('input[type="search"], input[name="s"]')) return;
      const inp = form.querySelector('input[type="email"], input[placeholder*="work email" i]');
      if (!inp) return;
      const btnText = (form.querySelector('button[type="submit"], button')?.textContent || '').trim();
      if (!/get started|sign up|start free|try free|free forever/i.test(btnText)) return;
      form.addEventListener('submit', (ev) => {
        ev.preventDefault();
        const val = (inp.value || '').trim();
        if (val && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)) {
          inp.focus();
          return;
        }
        goToSignup(val);
      });
    });
  }

  initGenericTabsAndAccordions();
  initSignupEmailCapture();
})();
