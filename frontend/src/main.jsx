import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import './index.css';
import './styles/passwordMeter.css';
import { LanguageProvider } from './contexts/LanguageContext.jsx';
import { ThemeProvider } from './contexts/ThemeContext.jsx';
import { WeatherProvider } from './contexts/WeatherContext.jsx';
import { Provider } from 'react-redux';
import { store } from './store/store.js';
import { registerServiceWorker } from './utils/registerServiceWorker.js';
import ErrorBoundary from './components/ErrorBoundary.jsx';

registerServiceWorker();

if (typeof globalThis.global === 'undefined') {
  globalThis.global = globalThis;
}

// Guard React Virtual DOM against browser extensions & auto-translate mutating text nodes
// (prevents NotFoundError: Failed to execute 'insertBefore' / 'removeChild' on 'Node')
if (typeof window !== 'undefined' && typeof Node === 'function' && Node.prototype) {
  const originalRemoveChild = Node.prototype.removeChild;
  Node.prototype.removeChild = function patchedRemoveChild(child) {
    if (child && child.parentNode !== this) {
      return child;
    }
    return originalRemoveChild.apply(this, arguments);
  };

  const originalInsertBefore = Node.prototype.insertBefore;
  Node.prototype.insertBefore = function patchedInsertBefore(newNode, referenceNode) {
    if (referenceNode && referenceNode.parentNode !== this) {
      if (referenceNode.parentNode && referenceNode.parentNode.parentNode === this) {
        return originalInsertBefore.call(this, newNode, referenceNode.parentNode);
      }
      return originalInsertBefore.call(this, newNode, null);
    }
    return originalInsertBefore.apply(this, arguments);
  };
}

// Map legacy 'unload' event listeners to 'pagehide' to prevent browser permissions policy violations
if (typeof window !== 'undefined' && window.addEventListener) {
  const originalAddEventListener = window.addEventListener.bind(window);
  window.addEventListener = (type, listener, options) => {
    if (type === 'unload') {
      return originalAddEventListener('pagehide', listener, options);
    }
    return originalAddEventListener(type, listener, options);
  };
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <Provider store={store}>
        <BrowserRouter>
          <ThemeProvider>
            <LanguageProvider>
              <WeatherProvider>
                <App />
              </WeatherProvider>
            </LanguageProvider>
          </ThemeProvider>
        </BrowserRouter>
      </Provider>
    </ErrorBoundary>
  </React.StrictMode>
);

