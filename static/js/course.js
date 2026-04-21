// course.js v2 — modules, lessons, quizzes, certificates
AuthManager.init();

const BASE  = BASEURL;
const tok   = () => localStorage.getItem('token');
const $     = id => document.getElementById(id);
const params   = new URLSearchParams(location.search);
const courseId = params.get('id');
if (!courseId) location.assign('/dashboard.html');

let courseData    = null;
let enrollment    = null;   // live enrollment object from server
let isEnrolled    = false;
let activeMod     = null;   // current module object
let activeLesson  = null;   // current lesson object (if inside a module)
let quizData      = null;   // course quiz
let myBestAttempt = null;   // best quiz attempt
let certData      = null;   // cert request
let lastAttemptId = null;   // for email score

async function api(path, opts = {}) {
  const h = { 'Content-Type': 'application/json' };
  if (tok()) h.authorization = `Bearer ${tok()}`;
  const res = await fetch(`${BASE}${path}`, { ...opts, headers: { ...h, ...(opts.headers||{}) } });
  const d   = await res.json();
  if (!res.ok) throw new Error(d.message || 'Error');
  return d;
}

// ── Video embed ───────────────────────────────────────────────
function toEmbed(url) {
  if (!url) return null;
  const yt = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([^&?/]+)/);
  if (yt) return `https://www.youtube.com/embed/${yt[1]}?rel=0`;
  const vm = url.match(/vimeo\.com\/(\d+)/);
  if (vm) return `https://player.vimeo.com/video/${vm[1]}`;
  return url;
}

function renderVideo(url, wrap) {
  if (!url) { wrap.innerHTML = `<div class="absolute inset-0 flex items-center justify-center" style="background:#0f172a;border-radius:12px;color:#fff;opacity:.5;font-size:.9rem;">No video</div>`; return; }
  const embed = toEmbed(url);
  if (embed.match(/\.(mp4|webm|ogg)$/i)) {
    wrap.innerHTML = `<video controls autoplay style="width:100%;height:100%;"><source src="${embed}"></video>`;
  } else {
    wrap.innerHTML = `<iframe src="${embed}" allowfullscreen allow="autoplay; encrypted-media"></iframe>`;
  }
}

// ── Mark complete helpers (fix: use server source of truth) ──
function isDone(modId) {
  return enrollment?.completedModules?.some(m => m.toString() === modId.toString()) ?? false;
}

// FIX: Only update UI after server confirms — never on button click alone
function updateMarkBtn(modId) {
  if (!isEnrolled) { $('mark-done-btn').classList.add('hidden'); $('already-done-tag').classList.add('hidden'); return; }
  const done = isDone(modId);
  $('mark-done-btn').classList.toggle('hidden', done);
  $('mark-done-btn').textContent = 'Mark as Complete';
  $('mark-done-btn').disabled    = false;
  const tag = $('already-done-tag');
  tag.classList.toggle('hidden', !done);
  if (!done) tag.style.display = 'none'; else tag.style.display = 'inline-flex';
}

// ── Play a module or lesson ──────────────────────────────────
function playItem(mod, lesson = null) {
  activeMod    = mod;
  activeLesson = lesson;
  const url    = lesson ? lesson.videoUrl : mod.videoUrl;
  const title  = lesson ? `${mod.title} › ${lesson.title}` : mod.title;
  const desc   = lesson ? (lesson.description || '') : (mod.description || '');

  renderVideo(url, $('video-wrap'));
  $('now-playing').textContent = title;
  $('module-desc').textContent  = desc;

  // Highlight sidebar
  document.querySelectorAll('.module-item, .lesson-item').forEach(e => e.classList.remove('active'));
  if (lesson) {
    document.querySelector(`.lesson-item[data-lid="${lesson._id}"]`)?.classList.add('active');
  } else {
    document.querySelector(`.module-item[data-id="${mod._id}"]`)?.classList.add('active');
  }

  // Mark done button only applies to modules (not sub-lessons)
  if (!lesson) updateMarkBtn(mod._id);
  else { $('mark-done-btn').classList.add('hidden'); $('already-done-tag').classList.add('hidden'); }
}

// ── Render module + lesson list ──────────────────────────────
function renderModules() {
  const mods = courseData?.modules || [];
  if (!mods.length) { $('module-list').innerHTML = `<div class="text-center py-6 text-gray-400 text-sm">No content yet.</div>`; return; }

  const totalMods  = mods.length;
  const doneMods   = mods.filter(m => isDone(m._id)).length;
  const pct        = totalMods > 0 ? Math.round((doneMods / totalMods) * 100) : 0;
  $('prog-fill').style.width  = `${pct}%`;
  $('prog-pct').textContent   = `${pct}%`;
  $('prog-label').textContent = `${doneMods} of ${totalMods} modules completed`;

  $('module-list').innerHTML = mods.map((m, i) => {
    const done     = isDone(m._id);
    const hasLess  = m.lessons?.length > 0;
    const doneIcon = done ? `<i class="fa fa-check"></i>` : `<span style="font-size:.75rem;font-weight:700;">${i+1}</span>`;

    const lessonsHtml = hasLess ? m.lessons.sort((a,b)=>a.order-b.order).map((l,li) => `
      <div class="lesson-item" data-lid="${l._id}" onclick="playItem(courseData.modules[${i}], courseData.modules[${i}].lessons[${li}])">
        <i class="fa fa-play text-gray-300 text-xs"></i>
        <span class="text-xs text-gray-700 truncate flex-1">${l.title}</span>
      </div>`).join('') : '';

    return `
      <div>
        <div class="module-item ${done?'done':''}" data-id="${m._id}" onclick="handleModClick(event,'${m._id}',${i})">
          <div class="mod-icon">${doneIcon}</div>
          <div class="flex-1 min-w-0">
            <div class="text-sm font-medium text-gray-900 truncate">${m.title}</div>
            ${done ? `<div class="text-xs text-green-600 font-medium">Completed</div>` : ''}
            ${hasLess ? `<div class="text-xs text-gray-400">${m.lessons.length} lessons</div>` : ''}
          </div>
          ${hasLess ? `<i class="fa fa-chevron-down text-gray-300 text-xs flex-shrink-0 mod-chevron-${m._id}"></i>` : `<i class="fa fa-play-circle text-gray-300 text-sm"></i>`}
        </div>
        ${hasLess ? `<div id="lessons-${m._id}" class="mt-1 space-y-1 pl-2 hidden">${lessonsHtml}</div>` : ''}
      </div>`;
  }).join('');

  // Show quiz section
  updateQuizSection(pct === 100);
  // Show cert section
  updateCertSection();
}

function handleModClick(e, modId, idx) {
  const mod = courseData.modules[idx];
  if (mod.lessons?.length > 0) {
    // Toggle lesson dropdown
    const lessonsEl = $(`lessons-${modId}`);
    const chevron   = document.querySelector(`.mod-chevron-${modId}`);
    const hidden    = lessonsEl.classList.contains('hidden');
    lessonsEl.classList.toggle('hidden', !hidden);
    if (chevron) chevron.className = `fa fa-chevron-${hidden?'up':'down'} text-gray-300 text-xs flex-shrink-0 mod-chevron-${modId}`;
    // Also play module video if it has one
    if (mod.videoUrl) playItem(mod);
    else document.querySelector(`.module-item[data-id="${modId}"]`)?.classList.add('active');
  } else {
    playItem(mod);
  }
}
window.handleModClick = handleModClick;
// window.playItem       = (mod, lesson) => {
//   // resolve mod from index if passed as object already
//   console.log("About  playing")
//   playItem(mod, lesson);
// };

// ── Mark module complete ─────────────────────────────────────
$('mark-done-btn').addEventListener('click', async () => {
  if (!activeMod || !isEnrolled) return;
  const modId = activeMod._id;
  // Immediately disable to prevent double-click
  $('mark-done-btn').textContent = 'Saving...';
  $('mark-done-btn').disabled    = true;
  try {
    const res = await api(`/course/${courseId}/module/${modId}/complete`, { method: 'POST' });
    // FIX: update enrollment from server response, then re-render
    enrollment = { ...enrollment, ...res.data };
    renderModules();
    updateMarkBtn(modId); // now reads from updated enrollment
  } catch (e) {
    // Revert on error
    $('mark-done-btn').textContent = 'Mark as Complete';
    $('mark-done-btn').disabled    = false;
    alert(e.message);
  }
});

// ── Quiz section ─────────────────────────────────────────────
let quizAnswers   = {};   // questionIndex -> optionIndex
let quizSubmitted = false;

function updateQuizSection(allModsDone) {
  if (!isEnrolled || !quizData) return;
  $('quiz-section').classList.remove('hidden');
  if (!allModsDone) {
    $('quiz-locked').classList.remove('hidden');
    $('quiz-content').classList.add('hidden');
    return;
  }
  $('quiz-locked').classList.add('hidden');
  $('quiz-content').classList.remove('hidden');
  renderQuiz();
}

function renderQuiz() {
  if (!quizData) return;
  $('quiz-title').textContent         = quizData.title;
  $('quiz-passing-badge').textContent = `Pass: ${quizData.passingScore}%`;

  if (myBestAttempt) {
    showQuizResult(myBestAttempt, false);
    return;
  }
  quizAnswers   = {};
  quizSubmitted = false;
  $('quiz-status-bar').classList.add('hidden');
  $('quiz-retake-btn').classList.add('hidden');
  $('quiz-email-btn').classList.add('hidden');
  $('quiz-submit-btn').classList.remove('hidden');

  $('quiz-questions').innerHTML = quizData.questions.map((q, qi) => `
    <div class="quiz-question" data-qi="${qi}">
      <p class="font-semibold text-gray-900 mb-3 text-sm">${qi+1}. ${q.question}</p>
      <div class="space-y-2">
        ${q.options.map((o, oi) => `
          <div class="quiz-option" data-qi="${qi}" data-oi="${oi}" onclick="selectOption(${qi},${oi})">
            <div class="option-circle">${String.fromCharCode(65+oi)}</div>
            <span class="text-sm text-gray-800">${o.text}</span>
          </div>`).join('')}
      </div>
    </div>`).join('');
}

window.selectOption = function(qi, oi) {
  if (quizSubmitted) return;
  quizAnswers[qi] = oi;
  document.querySelectorAll(`.quiz-option[data-qi="${qi}"]`).forEach(el => el.classList.remove('selected'));
  document.querySelector(`.quiz-option[data-qi="${qi}"][data-oi="${oi}"]`)?.classList.add('selected');
};

$('quiz-submit-btn').addEventListener('click', async () => {
  if (!quizData) return;
  const total     = quizData.questions.length;
  const answered  = Object.keys(quizAnswers).length;
  if (answered < total) { alert(`Please answer all ${total} questions before submitting.`); return; }

  $('quiz-submit-btn').textContent = 'Submitting...';
  $('quiz-submit-btn').disabled    = true;
  try {
    const answers = quizData.questions.map((q, i) => ({
      questionId:    (q._id || String(i)),
      selectedIndex: quizAnswers[i] ?? -1
    }));
    const res = await api('/quiz/submit', { method: 'POST', body: JSON.stringify({ quizId: quizData._id, courseId, answers }) });
    lastAttemptId = res.data.attemptId;
    myBestAttempt = { score: res.data.score, passed: res.data.passed, passingScore: res.data.passingScore, results: res.data.results };
    showQuizResult(myBestAttempt, true);
    // Refresh cert section
    if (res.data.passed) updateCertSection();
  } catch (e) {
    $('quiz-submit-btn').textContent = 'Submit Quiz';
    $('quiz-submit-btn').disabled    = false;
    alert(e.message);
  }
});

function showQuizResult(attempt, showAnswers) {
  quizSubmitted = true;
  const passed  = attempt.passed;
  const bar     = $('quiz-status-bar');
  bar.classList.remove('hidden');
  bar.style.background = passed ? '#f0fdf4' : '#fef2f2';
  bar.style.color      = passed ? '#16a34a' : '#dc2626';
  bar.textContent      = passed
    ? `✓ Passed! Score: ${attempt.score}% (Required: ${attempt.passingScore}%)`
    : `✗ Not passed. Score: ${attempt.score}% (Required: ${attempt.passingScore}%)`;

  $('quiz-submit-btn').classList.add('hidden');
  $('quiz-retake-btn').classList.remove('hidden');
  if (lastAttemptId) $('quiz-email-btn').classList.remove('hidden');

  // Reveal answers if provided
  if (showAnswers && attempt.results) {
    attempt.results.forEach((r, qi) => {
      const opts = document.querySelectorAll(`.quiz-option[data-qi="${qi}"]`);
      opts.forEach((el, oi) => {
        const optText = el.querySelector('span')?.textContent?.trim();
        if (optText === r.correctAnswer)  el.classList.add('reveal-correct');
        if (optText === r.yourAnswer && !r.isCorrect) el.classList.add('wrong');
        if (optText === r.yourAnswer && r.isCorrect)  el.classList.add('correct');
      });
    });
  }
}

$('quiz-retake-btn').addEventListener('click', () => {
  myBestAttempt = null;
  quizSubmitted = false;
  lastAttemptId = null;
  $('quiz-status-bar').classList.add('hidden');
  $('quiz-retake-btn').classList.add('hidden');
  $('quiz-email-btn').classList.add('hidden');
  renderQuiz();
});

$('quiz-email-btn').addEventListener('click', async () => {
  if (!lastAttemptId) return;
  $('quiz-email-btn').textContent = 'Sending...';
  $('quiz-email-btn').disabled    = true;
  try {
    await api(`/quiz/attempts/${lastAttemptId}/email-score`, { method: 'POST' });
    $('quiz-email-btn').textContent = '✓ Sent!';
    setTimeout(() => { $('quiz-email-btn').textContent = '✉ Email My Score'; $('quiz-email-btn').disabled = false; }, 2500);
  } catch (e) {
    $('quiz-email-btn').textContent = '✉ Email My Score';
    $('quiz-email-btn').disabled    = false;
    alert(e.message);
  }
});

// ── Certificate section ──────────────────────────────────────
function updateCertSection() {
  if (!isEnrolled) return;
  const allDone = enrollment?.isCompleted;
  const quizPassed = !quizData || myBestAttempt?.passed;

  if (!allDone || !quizPassed) return; // not eligible yet

  $('cert-wrap').classList.remove('hidden');

  if (certData) {
    $('cert-request-btn').classList.add('hidden');
    const msg = $('cert-status-msg');
    msg.classList.remove('hidden');

    if (certData.status === 'approved') {
      msg.textContent = '🎓 Certificate approved!';
      // Show download/email buttons
      $('cert-download-wrap').classList.remove('hidden');
      $('cert-download-wrap').style.display = 'flex';
    } else if (certData.status === 'pending') {
      msg.textContent = '⏳ Certificate request pending admin review';
    } else {
      msg.textContent = '❌ Request rejected — contact support';
    }
  }
}

$('cert-request-btn').addEventListener('click', async () => {
  $('cert-request-btn').textContent = 'Submitting...';
  $('cert-request-btn').disabled    = true;
  try {
    const res = await api(`/certificates/${courseId}/request`, { method: 'POST' });
    certData   = res.data;
    updateCertSection();
  } catch (e) {
    $('cert-request-btn').textContent = '🎓 Request Certificate';
    $('cert-request-btn').disabled    = false;
    alert(e.message);
  }
});

$('cert-download-btn')?.addEventListener('click', () => {
  if (!certData?._id) return;
  window.open(`${BASE}/certificates/${certData._id}/download`, '_blank');
});

$('cert-email-btn')?.addEventListener('click', async () => {
  if (!certData?._id) return;
  $('cert-email-btn').textContent = 'Sending...';
  $('cert-email-btn').disabled    = true;
  try {
    await api(`/certificates/${certData._id}/email`, { method: 'POST' });
    $('cert-email-btn').textContent = '✓ Sent!';
    setTimeout(() => { $('cert-email-btn').textContent = '✉ Email Me'; $('cert-email-btn').disabled = false; }, 2500);
  } catch (e) {
    $('cert-email-btn').textContent = '✉ Email Me';
    $('cert-email-btn').disabled    = false;
    alert(e.message);
  }
});

// ── Enroll ───────────────────────────────────────────────────
$('enroll-btn').addEventListener('click', async () => {
  if (!tok()) { location.assign('/signin.html'); return; }
  $('enroll-btn').textContent = 'Enrolling...';
  $('enroll-btn').disabled    = true;
  try {
    await api(`/course/${courseId}/enroll`, { method: 'POST' });
    location.reload();
  } catch (e) {
    alert(e.message);
    $('enroll-btn').textContent = 'Enroll Now';
    $('enroll-btn').disabled    = false;
  }
});

// ── Load ─────────────────────────────────────────────────────
async function load() {
  try {
    const courseRes = await api(`/course/${courseId}`);
    courseData = courseRes.data;
    $('course-title').textContent = courseData.title;
    $('course-desc').textContent  = courseData.description || '';
    // Make courseData globally accessible for onclick handlers
    window.courseData = courseData;

    if (tok()) {
      // Enrollment
      try {
        const er = await api('/course/user/enrollments');
        const match = (er.data||[]).find(e => {
          const id = e.course?._id || e.course;
          return id?.toString() === courseId;
        });
        if (match) { isEnrolled = true; enrollment = match; }
      } catch(_) {}

      // Course quiz
      try {
        const qr = await api(`/quiz/course/${courseId}`);
        quizData = qr.data;
        if (quizData && isEnrolled) {
          // Get best attempt
          const ar = await api(`/quiz/attempts/${quizData._id}`);
          if (ar.data?.length) {
            myBestAttempt = ar.data.reduce((best, a) => a.score > (best?.score||0) ? a : best, null);
            if (myBestAttempt) lastAttemptId = myBestAttempt._id || myBestAttempt.attemptId;
          }
        }
      } catch(_) {}

      // Cert request
      try {
        const cr = await api('/certificates/mine');
        certData = (cr.data||[]).find(c => {
          const id = c.course?._id || c.course;
          return id?.toString() === courseId;
        }) || null;
      } catch(_) {}
    }

    if (!isEnrolled && tok()) $('enroll-btn').classList.remove('hidden');
    renderModules();
    if (courseData.modules?.length) playItem(courseData.modules[0]);
  } catch(e) {
    $('course-title').textContent = 'Course not found';
    console.error(e);
  }
}

load();
