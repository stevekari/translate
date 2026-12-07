import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';

export default function ScrollToTopButton() {
  const location = useLocation();
  const [visible, setVisible] = useState(false);
  const activeContainerRef = useRef(null);

  useEffect(() => {
    setVisible(false);
    activeContainerRef.current = null;
  }, [location.pathname]);

  useEffect(() => {
    const getWindowScrollY = () =>
      window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0;

    const handleScroll = (event) => {
      const target = event?.target;
      const winY = getWindowScrollY();

      if (
        target &&
        target !== document &&
        target !== window &&
        target !== document.documentElement &&
        target !== document.body &&
        typeof target.scrollTop === 'number' &&
        target.scrollHeight > target.clientHeight + 40
      ) {
        // Ignore horizontal carousels or tiny dropdown lists
        if (target.clientHeight >= 220) {
          activeContainerRef.current = target.scrollTop > 220 ? target : null;
          setVisible(target.scrollTop > 220 || winY > 220);
        }
        return;
      }

      if (winY > 220) {
        setVisible(true);
      } else {
        const containerTop = activeContainerRef.current?.scrollTop || 0;
        setVisible(containerTop > 220);
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true, capture: true });
    return () => window.removeEventListener('scroll', handleScroll, { capture: true });
  }, []);

  const handleScrollToTop = () => {
    try {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      document.documentElement?.scrollTo?.({ top: 0, behavior: 'smooth' });
      if (activeContainerRef.current && typeof activeContainerRef.current.scrollTo === 'function') {
        activeContainerRef.current.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } catch {
      window.scrollTo(0, 0);
    }
  };

  if (!visible) return null;

  return (
    <button
      type="button"
      className="gio-scroll-top-btn"
      onClick={handleScrollToTop}
      title="Back to top"
      aria-label="Scroll back to top"
    >
      <i className="fa-solid fa-arrow-up" aria-hidden="true" />
    </button>
  );
}
