/* ═══════════════════════════════════════════════════════════════
   WeAchive — main.js
   Shared JS for dashboard interactivity (calendar & todo)
═══════════════════════════════════════════════════════════════ */

/* ── ToDo toggle ─────────────────────────────────────────────── */
function toggleTodo(item) {
  var cb = item.querySelector('.todo-checkbox');
  var lb = item.querySelector('.todo-label');
  cb.classList.toggle('done');
  lb.classList.toggle('done');
}

/* ── Add new todo ────────────────────────────────────────────── */
function addTodo() {
  var input = document.getElementById('todoInput');
  var text = input.value.trim();
  if (!text) return;

  var list = document.getElementById('todoList');
  var item = document.createElement('div');
  item.className = 'todo-item';
  item.onclick = function () { toggleTodo(this); };
  item.innerHTML =
    '<div class="todo-checkbox"></div>' +
    '<span class="todo-label">' + text + '</span>';

  list.appendChild(item);
  input.value = '';
  input.focus();
}

/* ── Calendar ────────────────────────────────────────────────── */
var calDate = new Date();

var MONTHS = [
  'January','February','March','April','May','June',
  'July','August','September','October','November','December'
];

var MARKED_DAYS = [3, 7, 12, 18, 22, 25, 28];

function buildCalendar() {
  var year  = calDate.getFullYear();
  var month = calDate.getMonth();

  /* Month label */
  var label = document.getElementById('calMonthLabel');
  if (label) label.textContent = MONTHS[month] + ' ' + year;

  var grid = document.getElementById('calGrid');
  if (!grid) return;
  grid.innerHTML = '';

  /* Day-name headers */
  ['Mo','Tu','We','Th','Fr','Sa','Su'].forEach(function (d) {
    var el = document.createElement('div');
    el.className = 'cal-day-name';
    el.textContent = d;
    grid.appendChild(el);
  });

  /* Leading empty cells (Monday-start grid) */
  var firstDay = new Date(year, month, 1).getDay();
  var offset   = (firstDay === 0) ? 6 : firstDay - 1;
  for (var i = 0; i < offset; i++) {
    var el = document.createElement('div');
    el.className = 'cal-day empty';
    grid.appendChild(el);
  }

  /* Day cells */
  var today        = new Date();
  var daysInMonth  = new Date(year, month + 1, 0).getDate();

  for (var d = 1; d <= daysInMonth; d++) {
    var el = document.createElement('div');
    el.className = 'cal-day';
    el.textContent = d;

    var isToday =
      d === today.getDate() &&
      month === today.getMonth() &&
      year  === today.getFullYear();

    if (isToday) {
      el.classList.add('today');
    } else if (MARKED_DAYS.indexOf(d) !== -1) {
      el.classList.add('marked');
    }

    grid.appendChild(el);
  }
}

function changeMonth(dir) {
  calDate.setMonth(calDate.getMonth() + dir);
  buildCalendar();
}

/* ── Init (called on dashboard page load) ────────────────────── */
document.addEventListener('DOMContentLoaded', function () {
  if (document.getElementById('calGrid')) {
    buildCalendar();
  }

  /* Enter key on todo input */
  var todoInput = document.getElementById('todoInput');
  if (todoInput) {
    todoInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') addTodo();
    });
  }
});
