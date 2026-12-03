document.addEventListener('DOMContentLoaded', function () {

  // ===== HELPERS =====
  function setText(id, value) {
    var el = document.getElementById(id);
    if (el) el.textContent = value;
  }

  function getVal(id) {
    var el = document.getElementById(id);
    if (!el) return null;
    var v = el.value;
    return v === '' ? null : parseFloat(v);
  }

  // ===== CLOCK =====
  function updateTime() {
    var now = new Date();
    var hh = String(now.getHours()).padStart(2, '0');
    var mm = String(now.getMinutes()).padStart(2, '0');
    setText('hora', hh + ':' + mm);
  }
  updateTime();
  setInterval(updateTime, 1000);

  // ===== COUNTERS =====
  function animateCounter(id, target, duration) {
    var el = document.getElementById(id);
    if (!el) return;
    var start = performance.now();
    function step(now) {
      var p = Math.min((now - start) / duration, 1);
      el.textContent = Math.floor(p * target);
      if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }
  animateCounter('contador1', 342, 1800);
  animateCounter('contador2', 128, 1800);
  animateCounter('contador3', 47, 1800);

  // ===== STATE =====
  var reportType = 'morning';
  var STORAGE_KEY = 'marie_curie_reports_' + new Date().toISOString().slice(0, 10);

  // ===== REPORT TYPE SELECTOR =====
  var btnMorning = document.getElementById('btn-morning');
  var btnAfternoon = document.getElementById('btn-afternoon');
  var bloqueAnterior = document.getElementById('bloque-anterior');
  var formTitle = document.getElementById('form-title');

  function setReportType(type) {
    reportType = type;
    if (btnMorning) btnMorning.classList.toggle('active', type === 'morning');
    if (btnAfternoon) btnAfternoon.classList.toggle('active', type === 'afternoon');
    if (bloqueAnterior) bloqueAnterior.hidden = (type !== 'afternoon');
    if (formTitle) {
      formTitle.textContent = type === 'morning' ? '🌅 Morning readings' : '🌇 Afternoon readings';
    }
  }

  if (btnMorning) btnMorning.addEventListener('click', function () { setReportType('morning'); });
  if (btnAfternoon) btnAfternoon.addEventListener('click', function () { setReportType('afternoon'); });

  // ===== STORAGE =====
  function loadReports() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (e) {
      return [];
    }
  }

  function saveReport(report) {
    var reports = loadReports();
    reports.push(report);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(reports));
    } catch (e) {}
    renderHistory();
  }

  function clearReports() {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (e) {}
    renderHistory();
  }

  // ===== AUTOFILL =====
  var btnAutofill = document.getElementById('btn-autofill');
  if (btnAutofill) {
    btnAutofill.addEventListener('click', function () {
      var reports = loadReports();
      var morning = null;
      for (var i = 0; i < reports.length; i++) {
        if (reports[i].type === 'morning') { morning = reports[i]; break; }
      }
      if (!morning) {
        alert('No morning report saved yet for today.');
        return;
      }
      var map = {
        'prev-temp': morning.data.temperature,
        'prev-humedad': morning.data.humidity,
        'prev-radiacion': morning.data.solarRadiation,
        'prev-viento': morning.data.wind,
        'prev-precipitacion': morning.data.precipitation
      };
      Object.keys(map).forEach(function (id) {
        var el = document.getElementById(id);
        if (el && map[id] != null) el.value = map[id];
      });
    });
  }

  // ===== FORECAST MODEL =====
  // Inputs: temperature (°C), humidity (%), solarRadiation (W/m²),
  //         wind (km/h), precipitation (mm)
  function predictForecast(current, previous, type) {
    var rainProb = 0;
    var temp = current.temperature;
    var hum = current.humidity;
    var rad = current.solarRadiation;
    var wind = current.wind;
    var rain = current.precipitation;

    // --- Base rain probability ---
    if (hum > 70) rainProb += 20;
    if (hum > 85) rainProb += 20;
    if (rain > 0) rainProb += 25;
    if (wind > 25) rainProb += 10;
    if (rad < 200 && type === 'morning') rainProb += 15;
    if (rad < 100) rainProb += 10;

    // --- Trends from morning ---
    var dTemp = 0, dHum = 0, dRad = 0, dWind = 0;
    var hasTrend = false;

    if (previous && previous.solarRadiation != null) {
      hasTrend = true;
      dTemp = current.temperature - previous.temperature;
      dHum = current.humidity - previous.humidity;
      dRad = current.solarRadiation - previous.solarRadiation;
      dWind = current.wind - previous.wind;

      // Radiation dropping fast -> clouds arriving
      if (dRad < -250) rainProb += 20;
      else if (dRad < -100) rainProb += 10;

      // Humidity rising -> moisture building
      if (dHum > 15) rainProb += 10;
      else if (dHum > 8) rainProb += 5;

      // Heat + humidity + high radiation -> afternoon storms
      if (temp > 25 && hum > 70 && rad > 500) rainProb += 15;

      // Wind rising -> change in weather
      if (dWind > 10) rainProb += 5;
    }

    // Morning-only: very high radiation + humidity = convective risk
    if (type === 'morning' && rad > 700 && hum > 75) rainProb += 10;

    rainProb = Math.min(rainProb, 99);

    // --- Expected temperature at end of horizon ---
    var horizonHours = type === 'morning' ? 6 : 4;
    var tempDelta = 0;

    if (type === 'morning') {
      tempDelta = 1.5;
      if (rad > 600) tempDelta += 1.0;
      if (hum > 80) tempDelta -= 1.5;
      if (rain > 0) tempDelta -= 2.0;
      if (hasTrend) tempDelta += dTemp * 0.5;
    } else {
      tempDelta = -1.2;
      if (rad < 200) tempDelta -= 0.8;
      if (hum > 80) tempDelta -= 0.8;
      if (rain > 0) tempDelta -= 1.5;
      if (hasTrend) tempDelta += dTemp * 0.3;
    }
    var expectedTemp = +(temp + tempDelta).toFixed(1);

    // --- Risk level ---
    var risk = 'Low';
    if (rainProb >= 40) risk = 'Medium';
    if (rainProb >= 70 || wind > 40) risk = 'High';

    // --- Message logic ---
    var icon = '🌤️';
    var title = 'Stable weather';
    var sub = '';
    var message = '';

    if (type === 'morning') {
      sub = 'Expected through early afternoon';
      if (rainProb >= 70) {
        icon = '🌧️';
        title = 'Rain likely this afternoon';
        message = 'Humidity and solar radiation trends point to rain during the afternoon. Bring a raincoat and protect the station equipment.';
      } else if (rainProb >= 40) {
        icon = '🌦️';
        title = 'Unstable afternoon ahead';
        message = 'There is a chance of showers in the afternoon. Watch the sky and check the station after lunch.';
      } else if (rad > 700 && temp > 25) {
        icon = '☀️';
        title = 'Hot and sunny morning';
        message = 'High solar radiation and warm temperatures. Stay hydrated and use sun protection during outdoor activities.';
      } else if (wind > 35) {
        icon = '💨';
        title = 'Windy day';
        message = 'Wind will remain strong through the morning. Secure loose objects and avoid outdoor activities that could be affected.';
      } else {
        message = 'Conditions look stable through the early afternoon. Good day for outdoor activities.';
      }
    } else {
      sub = 'Expected until end of school day';
      if (rainProb >= 70) {
        icon = '🌧️';
        title = 'Rain likely at dismissal';
        message = 'High chance of rain around dismissal time. Plan for raincoats, umbrellas and safe transport home.';
      } else if (rainProb >= 40) {
        icon = '🌦️';
        title = 'Possible showers at dismissal';
        message = 'Some showers are possible before the end of the day. Keep an umbrella handy for the ride home.';
      } else if (rad < 100 && hum > 80) {
        icon = '☁️';
        title = 'Overcast dismissal';
        message = 'Skies will be cloudy and humid at dismissal. No rain expected, but the air will feel heavy.';
      } else if (wind > 35) {
        icon = '💨';
        title = 'Windy dismissal';
        message = 'Strong wind expected at dismissal. Be careful with loose items and outdoor waiting areas.';
      } else {
        message = 'Conditions should remain stable through dismissal. A calm end of the school day.';
      }
    }

    return {
      rainProbability: rainProb,
      expectedTemperature: expectedTemp,
      riskLevel: risk,
      icon: icon,
      title: title,
      sub: sub,
      message: message,
      horizonHours: horizonHours,
      trends: hasTrend ? {
        temp: dTemp,
        humidity: dHum,
        solarRadiation: dRad,
        wind: dWind
      } : null
    };
  }

  // ===== RENDER TRENDS =====
  function renderTrends(trends) {
    var container = document.getElementById('res-tendencias');
    var grid = document.getElementById('tendencias-grid');
    if (!container || !grid) return;

    if (!trends) {
      container.hidden = true;
      return;
    }

    grid.innerHTML = '';
    var items = [
      { label: 'Temperature', value: trends.temp, unit: '°C' },
      { label: 'Humidity', value: trends.humidity, unit: '%' },
      { label: 'Solar radiation', value: trends.solarRadiation, unit: 'W/m²' },
      { label: 'Wind', value: trends.wind, unit: 'km/h' }
    ];

    items.forEach(function (item) {
      var v = item.value;
      var cls = v > 0.1 ? 'up' : (v < -0.1 ? 'down' : 'flat');
      var arrow = v > 0.1 ? '↑' : (v < -0.1 ? '↓' : '→');
      var row = document.createElement('div');
      row.className = 'tendencia-item';
      row.innerHTML =
        '<span class="tendencia-label">' + item.label + '</span>' +
        '<span class="tendencia-valor ' + cls + '">' + arrow + ' ' +
        (v >= 0 ? '+' : '') + v.toFixed(1) + ' ' + item.unit + '</span>';
      grid.appendChild(row);
    });

    container.hidden = false;
  }

  // ===== FORM SUBMIT =====
  var form = document.getElementById('formulario-clima');
  if (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();

      var current = {
        temperature: getVal('input-temp'),
        humidity: getVal('input-humedad'),
        solarRadiation: getVal('input-radiacion'),
        wind: getVal('input-viento'),
        precipitation: getVal('input-precipitacion')
      };

      if (current.temperature == null || current.humidity == null ||
          current.solarRadiation == null || current.wind == null ||
          current.precipitation == null) {
        alert('Please fill in all current readings.');
        return;
      }

      var previous = null;
      if (reportType === 'afternoon') {
        var pTemp = getVal('prev-temp');
        if (pTemp != null) {
          previous = {
            temperature: pTemp,
            humidity: getVal('prev-humedad'),
            solarRadiation: getVal('prev-radiacion'),
            wind: getVal('prev-viento'),
            precipitation: getVal('prev-precipitacion')
          };
        }
      }

      var result = predictForecast(current, previous, reportType);

      setText('res-horizonte', reportType === 'morning'
        ? 'Forecast for the next ' + result.horizonHours + ' hours'
        : 'Forecast until end of school day (' + result.horizonHours + ' h)');
      setText('res-icono', result.icon);
      setText('res-titulo', result.title);
      setText('res-sub', result.sub);
      setText('res-lluvia', result.rainProbability + '%');
      setText('res-temp', result.expectedTemperature + ' °C');
      setText('res-riesgo', result.riskLevel);
      setText('res-mensaje', result.message);

      renderTrends(result.trends);

      var empty = document.getElementById('resultados-vacio');
      var content = document.getElementById('resultados-contenido');
      if (empty) empty.hidden = true;
      if (content) content.hidden = false;

      var now = new Date();
      saveReport({
        type: reportType,
        time: String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0'),
        data: current,
        result: {
          rainProbability: result.rainProbability,
          expectedTemperature: result.expectedTemperature,
          riskLevel: result.riskLevel,
          title: result.title
        }
      });
    });
  }

  // ===== HISTORY =====
  function renderHistory() {
    var reports = loadReports();
    var historial = document.getElementById('historial');
    var lista = document.getElementById('historial-lista');
    if (!historial || !lista) return;

    if (reports.length === 0) {
      historial.hidden = true;
      return;
    }

    lista.innerHTML = '';
    reports.forEach(function (r) {
      var item = document.createElement('div');
      item.className = 'historial-item';
      var icon = r.type === 'morning' ? '🌅' : '🌇';
      item.innerHTML =
        '<span class="historial-hora">' + icon + ' ' + r.time + '</span>' +
        '<span class="historial-datos">' +
          r.data.temperature + '°C · ' +
          r.data.humidity + '% · ' +
          r.data.solarRadiation + ' W/m² · ' +
          r.data.wind + ' km/h' +
        '</span>' +
        '<span class="historial-resultado">' +
          r.result.rainProbability + '% rain · ' + r.result.riskLevel +
        '</span>';
      lista.appendChild(item);
    });

    historial.hidden = false;
  }

  var btnLimpiar = document.getElementById('btn-limpiar-historial');
  if (btnLimpiar) {
    btnLimpiar.addEventListener('click', function () {
      if (confirm('Clear today\'s saved reports?')) clearReports();
    });
  }

  renderHistory();

});
