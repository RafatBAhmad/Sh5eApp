/* لوحة تحكم المطوّر — شيخي
 * تتصل بنفس الـ API الذي يخدم هذه الصفحة (نفس الأصل، بلا CORS)
 */
(() => {
  const API = '/api';
  const $ = (id) => document.getElementById(id);

  let accessToken = sessionStorage.getItem('sh5e_admin_token') || null;
  let refreshToken = sessionStorage.getItem('sh5e_admin_refresh') || null;
  let fullPhone = '';

  // ---------- أدوات ----------
  const toast = (msg, isError = false) => {
    const el = document.createElement('div');
    el.className = 'toast' + (isError ? ' err' : '');
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; setTimeout(() => el.remove(), 350); }, 3000);
  };

  const api = async (path, options = {}) => {
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    const res = await fetch(API + path, { ...options, headers });
    const data = await res.json().catch(() => ({}));

    // انتهاء الجلسة → محاولة تجديد واحدة
    if (res.status === 401 && refreshToken && !options._retried) {
      const rr = await fetch(API + '/auth/refresh-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken })
      });
      const rd = await rr.json().catch(() => ({}));
      if (rd.success) {
        accessToken = rd.data.accessToken;
        refreshToken = rd.data.refreshToken;
        sessionStorage.setItem('sh5e_admin_token', accessToken);
        sessionStorage.setItem('sh5e_admin_refresh', refreshToken);
        return api(path, { ...options, _retried: true });
      }
      logout();
    }
    return { ok: res.ok, ...data };
  };

  const logout = () => {
    sessionStorage.removeItem('sh5e_admin_token');
    sessionStorage.removeItem('sh5e_admin_refresh');
    accessToken = null; refreshToken = null;
    $('panel-view').classList.add('hidden');
    $('login-view').classList.remove('hidden');
  };

  // ---------- الدخول ----------
  $('btn-send-otp').addEventListener('click', async () => {
    const btn = $('btn-send-otp');
    let number = $('phone').value.trim().replace(/^0/, '');
    if (number.length < 7) return ($('login-error').textContent = 'أدخل رقماً صحيحاً');
    fullPhone = $('country-code').value + number;

    btn.disabled = true;
    $('login-error').textContent = '';
    const res = await api('/auth/request-otp', {
      method: 'POST', body: JSON.stringify({ phoneNumber: fullPhone })
    });
    btn.disabled = false;

    if (res.success) {
      $('login-step-phone').classList.add('hidden');
      $('login-step-otp').classList.remove('hidden');
      $('otp').focus();
    } else {
      $('login-error').textContent = res.message || 'تعذر إرسال الرمز';
    }
  });

  $('btn-verify-otp').addEventListener('click', async () => {
    const btn = $('btn-verify-otp');
    btn.disabled = true;
    $('login-error').textContent = '';

    const res = await api('/auth/verify-otp', {
      method: 'POST',
      body: JSON.stringify({ phoneNumber: fullPhone, otp: $('otp').value.trim() })
    });
    btn.disabled = false;

    if (!res.success) {
      $('login-error').textContent = res.message || 'رمز غير صحيح';
      return;
    }
    if (!res.data.user.isPlatformAdmin) {
      $('login-error').textContent = 'هذا الحساب ليس من مطوّري المنصة ⛔';
      return;
    }

    accessToken = res.data.accessToken;
    refreshToken = res.data.refreshToken;
    sessionStorage.setItem('sh5e_admin_token', accessToken);
    sessionStorage.setItem('sh5e_admin_refresh', refreshToken);
    enterPanel(res.data.user.name);
  });

  $('btn-logout').addEventListener('click', logout);

  // ---------- اللوحة ----------
  const enterPanel = (name) => {
    $('login-view').classList.add('hidden');
    $('panel-view').classList.remove('hidden');
    $('user-name').textContent = name || '';
    loadOverview();
    loadInstitutes();
    loadSettings();
  };

  // التبويبات
  document.querySelectorAll('nav.tabs button').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('nav.tabs button').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      ['overview', 'institutes', 'pricing', 'create', 'broadcast'].forEach((t) => {
        $('tab-' + t).classList.toggle('hidden', t !== btn.dataset.tab);
      });
    });
  });

  // نظرة عامة
  const loadOverview = async () => {
    const res = await api('/admin/overview');
    if (!res.success) return toast(res.message || 'تعذر جلب الإحصائيات', true);
    const o = res.data;
    const items = [
      [o.institutes, 'الدور'], [o.totalUsers, 'المستخدمون'],
      [o.students, 'الطلاب'], [o.teachers, 'المشايخ'],
      [o.newUsersThisWeek, 'جدد هذا الأسبوع'], [o.completedRecitations, 'تسميعات مكتملة'],
      [o.scheduledRecitations, 'تسميعات قادمة'], [o.certificates, 'الشهادات'],
      [o.suspendedInstitutes, 'دور موقوفة']
    ];
    $('stats-grid').innerHTML = items
      .map(([n, l]) => `<div class="stat"><div class="num">${n ?? 0}</div><div class="lbl">${l}</div></div>`)
      .join('');
  };

  // الدور والاشتراكات
  const PLAN_LABELS = { trial: 'تجريبي', free: 'مجاني', paid: 'مدفوع' };
  let institutesCache = [];

  const loadInstitutes = async () => {
    const res = await api('/admin/institutes');
    if (!res.success) return toast(res.message || 'تعذر جلب الدور', true);
    institutesCache = res.data;

    // تعبئة قوائم الدور في نماذج الإنشاء والبث
    const options = institutesCache
      .map((i) => `<option value="${i._id}">${esc(i.name)}</option>`).join('');
    $('cu-institute').innerHTML = '<option value="">بدون دار</option>' + options;
    $('bc-institute').innerHTML = options;

    $('institutes-body').innerHTML = institutesCache.map((inst) => {
      const sub = inst.subscription || {};
      const suspended = sub.status === 'suspended';
      const expiry = sub.expiresAt ? sub.expiresAt.substring(0, 10) : '';
      const chip = suspended
        ? '<span class="chip suspended">موقوفة ⛔</span>'
        : `<span class="chip ${sub.plan || 'trial'}">${PLAN_LABELS[sub.plan] || 'تجريبي'}</span>`;
      return `<tr data-id="${inst._id}">
        <td><b>${esc(inst.name)}</b></td>
        <td>${esc(inst.owner?.name || '—')}<br><small dir="ltr">${esc(inst.owner?.phoneNumber || '')}</small></td>
        <td>${inst.membersCount || 0}</td>
        <td><select class="f-plan">
          <option value="trial" ${sub.plan === 'trial' ? 'selected' : ''}>تجريبي</option>
          <option value="free" ${sub.plan === 'free' ? 'selected' : ''}>مجاني</option>
          <option value="paid" ${sub.plan === 'paid' ? 'selected' : ''}>مدفوع</option>
        </select></td>
        <td>${chip}<br><label class="sus"><input type="checkbox" class="f-suspend" ${suspended ? 'checked' : ''}> إيقاف</label></td>
        <td><input type="date" class="f-expiry" value="${expiry}"></td>
        <td><button class="save">حفظ</button></td>
      </tr>`;
    }).join('');

    document.querySelectorAll('#institutes-body button.save').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const tr = btn.closest('tr');
        const id = tr.dataset.id;
        const expiryVal = tr.querySelector('.f-expiry').value;
        btn.disabled = true;
        const res2 = await api(`/admin/institutes/${id}/subscription`, {
          method: 'PUT',
          body: JSON.stringify({
            plan: tr.querySelector('.f-plan').value,
            status: tr.querySelector('.f-suspend').checked ? 'suspended' : 'active',
            expiresAt: expiryVal ? new Date(expiryVal).toISOString() : null
          })
        });
        btn.disabled = false;
        if (res2.success) { toast('تم تحديث الاشتراك ✅'); loadInstitutes(); loadOverview(); }
        else toast(res2.message || 'تعذر التحديث', true);
      });
    });
  };

  // إنشاء حساب
  // ---------- الأسعار وإعدادات المنصة ----------
  const loadSettings = async () => {
    const res = await api('/admin/settings');
    if (!res.success) return;
    const s = res.data;
    const p = s.pricing || {};
    ['monthly', 'semiannual', 'yearly'].forEach((k) => {
      if ($('pr-' + k)) $('pr-' + k).value = (p[k] && p[k].pricePerStudent) || 0;
      if ($('cur-' + k)) $('cur-' + k).value = (p[k] && p[k].currency) || 'ILS';
    });
    if ($('st-trial')) $('st-trial').value = s.trialDays ?? 7;
    if ($('st-grace')) $('st-grace').value = s.graceHours ?? 72;
    if ($('st-deletion')) $('st-deletion').value = s.deletionGraceDays ?? 30;
    if ($('st-notice')) $('st-notice').value = s.expiryNoticeDays ?? 3;
    if ($('st-min')) $('st-min').value = s.minimumCharge ?? 0;
    if ($('st-whatsapp')) $('st-whatsapp').value = s.contactWhatsapp || '';
  };

  const saveBtn = $('btn-save-settings');
  if (saveBtn) {
    saveBtn.addEventListener('click', async () => {
      saveBtn.disabled = true;
      const labels = { monthly: 'شهرية', semiannual: 'نصف سنوية (6 أشهر)', yearly: 'سنوية' };
      const pricing = {};
      ['monthly', 'semiannual', 'yearly'].forEach((k) => {
        pricing[k] = {
          pricePerStudent: Number($('pr-' + k).value || 0),
          currency: ($('cur-' + k).value || 'ILS').trim(),
          label: labels[k]
        };
      });
      const res = await api('/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({
          pricing,
          trialDays: Number($('st-trial').value || 7),
          graceHours: Number($('st-grace').value || 72),
          deletionGraceDays: Number($('st-deletion').value || 30),
          expiryNoticeDays: Number($('st-notice').value || 3),
          minimumCharge: Number($('st-min').value || 0),
          contactWhatsapp: ($('st-whatsapp').value || '').trim()
        })
      });
      saveBtn.disabled = false;
      toast(res.success ? 'تم حفظ الإعدادات ✅' : (res.message || 'تعذّر الحفظ'));
    });
  }

  $('btn-create-user').addEventListener('click', async () => {
    const btn = $('btn-create-user');
    const name = $('cu-name').value.trim();
    const phone = $('cu-phone').value.trim();
    if (!name || !phone) return toast('الاسم والرقم مطلوبان', true);

    btn.disabled = true;
    const res = await api('/admin/users', {
      method: 'POST',
      body: JSON.stringify({
        name, phoneNumber: phone,
        role: $('cu-role').value,
        instituteId: $('cu-institute').value || undefined
      })
    });
    btn.disabled = false;

    if (res.success) {
      toast('تم إنشاء الحساب ✅ — يدخل برقمه ورمز التحقق');
      $('cu-name').value = ''; $('cu-phone').value = '';
    } else toast(res.message || 'تعذر الإنشاء', true);
  });

  // إشعار عام
  $('bc-target').addEventListener('change', () => {
    const t = $('bc-target').value;
    $('bc-institute-wrap').classList.toggle('hidden', t !== 'institute');
    $('bc-role-wrap').classList.toggle('hidden', t !== 'role');
  });

  $('btn-broadcast').addEventListener('click', async () => {
    const btn = $('btn-broadcast');
    const title = $('bc-title').value.trim();
    const message = $('bc-message').value.trim();
    const target = $('bc-target').value;
    if (!title || !message) return toast('العنوان والنص مطلوبان', true);
    if (!confirm(target === 'all'
      ? 'سيصل الإشعار لجميع مستخدمي التطبيق. متابعة؟'
      : 'سيصل الإشعار للفئة المحددة. متابعة؟')) return;

    btn.disabled = true;
    const res = await api('/admin/broadcast', {
      method: 'POST',
      body: JSON.stringify({
        title, message, target,
        instituteId: target === 'institute' ? $('bc-institute').value : undefined,
        role: target === 'role' ? $('bc-role').value : undefined
      })
    });
    btn.disabled = false;

    if (res.success) {
      toast(res.message || 'تم الإرسال ✅');
      $('bc-title').value = ''; $('bc-message').value = '';
    } else toast(res.message || 'تعذر الإرسال', true);
  });

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  // ---------- الإقلاع: جلسة محفوظة؟ ----------
  (async () => {
    if (!accessToken) return;
    const res = await api('/auth/me');
    if (res.success && res.data.isPlatformAdmin) enterPanel(res.data.name);
    else logout();
  })();
})();
