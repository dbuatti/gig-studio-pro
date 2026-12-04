import { Link } from 'react-router-dom';
import { PRODUCT } from '@/config/product';

/** Product footer for public pages. Personal links only appear when configured. */
export const ProductFooter = () => {
  const linkClass = "text-[10px] font-black uppercase tracking-[0.2em] text-current transition-colors hover:text-indigo-500";
  return (
    <div className="p-8 pb-12 text-center flex flex-col items-center gap-4">
      <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-3 opacity-70 transition-opacity hover:opacity-100">
        <span className={linkClass}>© {new Date().getFullYear()} {PRODUCT.businessName || PRODUCT.name}</span>
        {PRODUCT.legalPublished && (
          <>
            <Link to="/privacy" className={linkClass}>Privacy</Link>
            <Link to="/terms" className={linkClass}>Terms</Link>
          </>
        )}
        {PRODUCT.contactEmail && (
          <a href={`mailto:${PRODUCT.contactEmail}`} className={linkClass}>Contact</a>
        )}
        {PRODUCT.supportUrl && (
          <a href={PRODUCT.supportUrl} target="_blank" rel="noopener noreferrer" className={linkClass}>
            Support development
          </a>
        )}
      </div>
    </div>
  );
};

