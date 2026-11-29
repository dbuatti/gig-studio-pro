export const MadeWithDyad = () => {
  return (
    <div className="p-8 pb-12 text-center flex flex-col items-center gap-4">
      <div className="flex items-center gap-6 opacity-70 transition-opacity hover:opacity-100">
        <a
          href="https://buymeacoffee.com/danielebuatti"
          target="_blank"
          rel="noopener noreferrer"
          className="text-[10px] font-black uppercase tracking-[0.2em] text-current transition-colors hover:text-indigo-500"
        >
          Support Development
        </a>
        <div className="h-1 w-1 rounded-full bg-current" />
        <a
          href="https://www.dyad.sh/"
          target="_blank"
          rel="noopener noreferrer"
          className="text-[10px] font-black uppercase tracking-[0.2em] text-current transition-colors hover:text-indigo-500"
        >
          Made with Dyad
        </a>
      </div>
    </div>
  );
};