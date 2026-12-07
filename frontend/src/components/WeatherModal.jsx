import { useEffect } from 'react';
import { useWeather } from '../contexts/WeatherContext';

export default function WeatherModal() {
  const {
    weather,
    loading,
    error,
    unit,
    toggleUnit,
    formatTemp,
    detectLocation,
    isDetecting,
    showWeatherModal,
    closeWeatherModal,
    tWeather,
  } = useWeather();

  // Keyboard shortcut: Esc to close modal
  useEffect(() => {
    if (!showWeatherModal) return;
    function handleKeyDown(e) {
      if (e.key === 'Escape') {
        closeWeatherModal();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showWeatherModal, closeWeatherModal]);

  if (!showWeatherModal) return null;

  return (
    <div className="weather-modal-overlay" role="dialog" aria-modal="true" aria-label="Weather Forecast">
      <div className="weather-modal-backdrop" onClick={closeWeatherModal}></div>

      <div className="weather-modal-card">
        {/* Top Header */}
        <div className="weather-modal-header">
          <div className="weather-modal-title">
            <i className="fa-solid fa-cloud-sun weather-header-icon"></i>
            <div>
              <h3>{tWeather('weatherAndForecast')}</h3>
              <span className="weather-header-subtitle">{tWeather('weatherSubtitle')}</span>
            </div>
          </div>

          <div className="weather-header-actions">
            {/* Unit Toggle */}
            <button
              type="button"
              className="weather-unit-toggle"
              onClick={toggleUnit}
              title={`Switch to °${unit === 'C' ? 'F' : 'C'}`}
              aria-label="Toggle temperature unit"
            >
              <span className={`unit-pill ${unit === 'C' ? 'active' : ''}`}>°C</span>
              <span className={`unit-pill ${unit === 'F' ? 'active' : ''}`}>°F</span>
            </button>

            {/* Close Button */}
            <button
              type="button"
              className="weather-close-btn"
              onClick={closeWeatherModal}
              title="Close (Esc)"
              aria-label="Close"
            >
              <i className="fa-solid fa-xmark"></i>
            </button>
          </div>
        </div>

        {/* Current Location Detection Toolbar */}
        <div className="weather-search-toolbar">
          <div
            style={{
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              padding: '10px 14px',
              borderRadius: '12px',
              background: 'rgba(255, 255, 255, 0.05)',
              border: '1px solid rgba(255, 255, 255, 0.1)',
              color: '#e2e8f0',
              fontSize: '0.9rem',
            }}
          >
            <i className="fa-solid fa-location-dot" style={{ color: '#38bdf8' }} />
            <span>
              {weather
                ? `${weather.cityName}${weather.country ? `, ${weather.country}` : ''}`
                : tWeather('detecting')}
            </span>
          </div>

          <button
            type="button"
            className="weather-detect-btn"
            onClick={detectLocation}
            disabled={isDetecting}
            title={tWeather('detectMyLocation')}
            aria-label={tWeather('detectMyLocation')}
          >
            <i className={`fa-solid ${isDetecting ? 'fa-spinner fa-spin' : 'fa-location-crosshairs'}`}></i>
            <span>{isDetecting ? tWeather('detecting') : tWeather('detectMyLocation')}</span>
          </button>
        </div>

        {error && (
          <div className="weather-alert-banner">
            <i className="fa-solid fa-circle-exclamation"></i>
            <span>{error}</span>
          </div>
        )}

        {loading && !weather && (
          <div className="weather-loading-card">
            <i className="fa-solid fa-cloud-sun fa-bounce"></i>
            <p>{tWeather('loadingWeather')}</p>
          </div>
        )}

        {/* Current Location Weather Hero */}
        {weather && (
          <div className="weather-hero-card">
            <div className="weather-hero-top">
              <div className="weather-location-details">
                <div className="weather-city-heading">
                  <h2>{weather.cityName}</h2>
                  <span className="weather-badge-gps" title="Live current location weather">
                    <i className="fa-solid fa-location-arrow"></i> {tWeather('myLocation')}
                  </span>
                </div>
                <p className="weather-country-name">
                  {weather.country ? weather.country : 'Current Location'}
                </p>
              </div>
            </div>

            <div className="weather-hero-main">
              <div className="weather-temp-group">
                <span className="weather-big-temp">{formatTemp(weather.temperature)}</span>
                <div className="weather-condition-desc">
                  <span className="weather-condition-text">{weather.conditionText}</span>
                  <span className="weather-feels-like">
                    {tWeather('feelsLike')} {formatTemp(weather.apparentTemperature)}
                  </span>
                </div>
              </div>

              <div className="weather-big-icon-wrap" style={{ color: weather.conditionColor }}>
                <i className={`${weather.conditionIcon} weather-hero-icon`}></i>
              </div>
            </div>

            {/* Quick Metrics (Humidity, Wind, High/Low, Rain Chance) */}
            <div className="weather-metrics-grid">
              <div className="weather-metric-item">
                <i className="fa-solid fa-droplet metric-icon humidity"></i>
                <div className="metric-text">
                  <span className="metric-label">{tWeather('humidity')}</span>
                  <strong className="metric-value">{weather.humidity}%</strong>
                </div>
              </div>

              <div className="weather-metric-item">
                <i className="fa-solid fa-wind metric-icon wind"></i>
                <div className="metric-text">
                  <span className="metric-label">{tWeather('wind')}</span>
                  <strong className="metric-value">{weather.windSpeed} km/h</strong>
                </div>
              </div>

              <div className="weather-metric-item">
                <i className="fa-solid fa-temperature-arrow-up metric-icon temp-high"></i>
                <div className="metric-text">
                  <span className="metric-label">{tWeather('highLow')}</span>
                  <strong className="metric-value">
                    {weather.forecast?.[0]
                      ? `${formatTemp(weather.forecast[0].maxTemp)} / ${formatTemp(weather.forecast[0].minTemp)}`
                      : '--'}
                  </strong>
                </div>
              </div>

              <div className="weather-metric-item">
                <i className="fa-solid fa-cloud-rain metric-icon rain"></i>
                <div className="metric-text">
                  <span className="metric-label">{tWeather('rainChance')}</span>
                  <strong className="metric-value">
                    {weather.forecast?.[0]?.precipitationProb ?? 0}%
                  </strong>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 7-Day Forecast for Current Location */}
        {weather?.forecast && weather.forecast.length > 0 && (
          <div className="weather-forecast-section">
            <div className="weather-forecast-header">
              <h4>
                <i className="fa-solid fa-calendar-days"></i> {tWeather('sevenDayForecast')}
              </h4>
            </div>

            <div className="weather-forecast-grid">
              {weather.forecast.map((day) => (
                <div key={day.date} className={`weather-forecast-day-card ${day.date === new Date().toISOString().split('T')[0] ? 'is-today' : ''}`}>
                  <span className="forecast-day-name">{day.dayName}</span>
                  <i className={`${day.icon} forecast-day-icon`} style={{ color: day.color }}></i>
                  <span className="forecast-day-label">{day.label}</span>

                  {day.precipitationProb > 0 && (
                    <span className="forecast-rain-prob">
                      <i className="fa-solid fa-droplet"></i> {day.precipitationProb}%
                    </span>
                  )}

                  <div className="forecast-temps">
                    <span className="forecast-temp-max">{formatTemp(day.maxTemp)}</span>
                    <span className="forecast-temp-min">{formatTemp(day.minTemp)}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
