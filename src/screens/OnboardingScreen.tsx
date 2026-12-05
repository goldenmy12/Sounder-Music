import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Bell, Check, ChevronLeft, ChevronRight, Folder, HardDrive } from 'lucide-react';

interface OnboardingScreenProps {
  importedCount: number;
  onTriggerImportFiles: () => void;
  onTriggerImportFolder: () => void;
  onComplete: () => void;
}

function ConcentricRippleStage({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative w-full aspect-square max-w-[340px] mx-auto flex items-center justify-center">
      {[1, 0.84, 0.68, 0.52].map((scale, i) => (
        <div
          key={scale}
          style={{
            width: `${scale * 100}%`,
            height: `${scale * 100}%`,
            opacity: 0.14 + i * 0.08,
          }}
          className="absolute rounded-full border border-white/20 pointer-events-none"
        />
      ))}
      <div className="relative z-10 flex items-center justify-center">{children}</div>
    </div>
  );
}

function MusicNoteGlyph() {
  return (
    <svg width="112" height="112" viewBox="0 0 112 112" fill="none" aria-hidden="true">
      <path
        d="M44 74.5V29.5C44 26.8 45.9 24.4 48.5 23.8L83.5 16.2C87.2 15.4 90.8 18.2 90.8 22V67.5"
        stroke="#888CA8"
        strokeWidth="12"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M44 37L90.8 27"
        stroke="#888CA8"
        strokeWidth="11"
        strokeLinecap="round"
      />
      <ellipse cx="33" cy="79" rx="15" ry="12.5" transform="rotate(-14 33 79)" fill="#888CA8" />
      <ellipse cx="79.5" cy="70.5" rx="15" ry="12.5" transform="rotate(-14 79.5 70.5)" fill="#888CA8" />
    </svg>
  );
}

function FingerprintGlyph() {
  return (
    <svg width="118" height="118" viewBox="0 0 120 120" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="obFingerGrad" x1="16" y1="16" x2="104" y2="104" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#6D5EF6" />
          <stop offset="48%" stopColor="#8CC6FF" />
          <stop offset="100%" stopColor="#6D63F7" />
        </linearGradient>
      </defs>
      <path
        d="M32 45C36 31 47 22 60 22C75 22 87 33 89 48C91 61 88 76 80 88"
        stroke="url(#obFingerGrad)"
        strokeWidth="7.5"
        strokeLinecap="round"
      />
      <path
        d="M28 60C28 42 42 33 60 33C74 33 81 44 80 58C79 71 74 84 65 95"
        stroke="url(#obFingerGrad)"
        strokeWidth="7.5"
        strokeLinecap="round"
      />
      <path
        d="M36 74C38 56 46 44 60 44C69 44 72 52 70 63C68 74 62 86 52 96"
        stroke="url(#obFingerGrad)"
        strokeWidth="7.5"
        strokeLinecap="round"
      />
      <path
        d="M46 86C50 75 55 64 58 55"
        stroke="url(#obFingerGrad)"
        strokeWidth="7.5"
        strokeLinecap="round"
      />
      <path
        d="M39 92C44 83 47 73 48 63"
        stroke="url(#obFingerGrad)"
        strokeWidth="7.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function PieStatsGlyph() {
  return (
    <svg width="118" height="118" viewBox="0 0 120 120" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="obPieA" x1="20" y1="24" x2="84" y2="96" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#8AC7FF" />
          <stop offset="55%" stopColor="#7784F8" />
          <stop offset="100%" stopColor="#6353EE" />
        </linearGradient>
        <linearGradient id="obPieB" x1="62" y1="18" x2="104" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#94D2FF" />
          <stop offset="100%" stopColor="#6F65F6" />
        </linearGradient>
      </defs>
      {/* Main left/bottom 3/4 pie */}
      <path
        d="M57 59L57 22C36.6 22 20 38.6 20 59C20 79.4 36.6 96 57 96C68.6 96 79 90.6 85.8 82.2L57 59Z"
        fill="url(#obPieA)"
      />
      {/* Top-right detached slice */}
      <path
        d="M66 51L66 18C84.2 18 99 32.8 99 51H66Z"
        fill="url(#obPieB)"
      />
      {/* Bottom-right detached slice */}
      <path
        d="M67 60H99C99 71.2 93.4 81.1 84.8 87L67 60Z"
        fill="url(#obPieB)"
        opacity="0.92"
      />
    </svg>
  );
}

export function OnboardingScreen({
  importedCount,
  onTriggerImportFiles,
  onTriggerImportFolder,
  onComplete,
}: OnboardingScreenProps) {
  // 1..3 = Feature slides, 4 = "Antes de começar!" (Splash is shown by AppSplashOverlay on every launch)
  const [step, setStep] = useState<number>(1);
  const [storageAllowed, setStorageAllowed] = useState<boolean>(importedCount > 0);
  const [notifAllowed, setNotifAllowed] = useState<boolean>(
    () => typeof Notification !== 'undefined' && Notification.permission === 'granted'
  );

  useEffect(() => {
    if (importedCount > 0) {
      setStorageAllowed(true);
    }
  }, [importedCount]);

  // Auto-advance splash after 2.1s (user can also tap immediately)
  useEffect(() => {
    if (step !== 0) return;
    const timer = window.setTimeout(() => setStep(1), 2100);
    return () => window.clearTimeout(timer);
  }, [step]);

  const handleRequestStorage = () => {
    setStorageAllowed(true);
    onTriggerImportFiles();
  };

  const handleRequestNotifications = async () => {
    if (typeof Notification !== 'undefined' && typeof Notification.requestPermission === 'function') {
      try {
        const res = await Notification.requestPermission();
        setNotifAllowed(res === 'granted' || res === 'default');
        return;
      } catch {
        // Fallback inside restricted iframe
      }
    }
    setNotifAllowed(true);
  };

  return (
    <div className="min-h-full w-full bg-[#07070B] text-white flex flex-col justify-between relative overflow-hidden">
      <AnimatePresence mode="wait">
        {step === 0 && (
          <motion.button
            key="splash"
            type="button"
            onClick={() => setStep(1)}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.35 }}
            className="flex-1 min-h-[820px] w-full flex items-center justify-center px-6 text-left"
          >
            <div className="flex items-center gap-4">
              {/* Glowing concentric play orb matching image_fbff1f79.png */}
              <div className="relative w-16 h-16 flex items-center justify-center shrink-0">
                <span className="absolute inset-0 rounded-full bg-[#6F62F6]/20 blur-md" />
                <span className="absolute inset-1 rounded-full bg-[#6F62F6]/25" />
                <span className="absolute inset-2.5 rounded-full bg-[#6F62F6]/45" />
                <span className="relative w-8 h-8 rounded-full bg-[#6F62F6] flex items-center justify-center shadow-[0_0_20px_rgba(111,98,246,0.75)]">
                  <svg width="13" height="14" viewBox="0 0 13 14" fill="none">
                    <path d="M2 1.8L11.5 7L2 12.2V1.8Z" fill="#FFFFFF" />
                  </svg>
                </span>
              </div>
              <div>
                <h1 className="text-[28px] font-medium tracking-tight leading-none">
                  <span className="text-[#6F62F6]">Sounder</span>{' '}
                  <span className="text-white">Music</span>
                </h1>
                <p className="text-[12px] text-[#8E8FA6] mt-1.5">Ouça música como nunca</p>
              </div>
            </div>
          </motion.button>
        )}

        {step >= 1 && step <= 3 && (
          <motion.div
            key={`slide-${step}`}
            initial={{ opacity: 0, x: 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -24 }}
            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            className="flex-1 min-h-[820px] px-6 pt-12 pb-10 flex flex-col justify-between"
          >
            {/* Visual Emblem with Concentric Ripples */}
            <div className="pt-4">
              <ConcentricRippleStage>
                {step === 1 && <MusicNoteGlyph />}
                {step === 2 && <FingerprintGlyph />}
                {step === 3 && <PieStatsGlyph />}
              </ConcentricRippleStage>
            </div>

            {/* Copy + Navigation + Progress Bar */}
            <div className="space-y-10 pb-2">
              <div className="min-h-[112px]">
                {step === 1 && (
                  <h2 className="text-[27px] leading-[1.24] font-normal tracking-tight text-white">
                    Todas as suas
                    <br />
                    músicas <span className="text-[#6F62F6]">offline</span> em
                    <br />
                    um único lugar
                  </h2>
                )}
                {step === 2 && (
                  <h2 className="text-[27px] leading-[1.24] font-normal tracking-tight text-white">
                    <span className="text-[#6F62F6]">Monitore</span> e{' '}
                    <span className="text-[#6F62F6]">aprenda</span>
                    <br />
                    como é o seu padrão
                    <br />
                    de escuta
                  </h2>
                )}
                {step === 3 && (
                  <h2 className="text-[27px] leading-[1.24] font-normal tracking-tight text-white">
                    <span className="text-[#6F62F6]">Explore estatísticas</span>
                    <br />
                    divertidas
                  </h2>
                )}
              </div>

              <div className="flex items-center justify-between">
                {step > 1 ? (
                  <button
                    type="button"
                    onClick={() => setStep((s) => Math.max(1, s - 1))}
                    className="w-12 h-12 rounded-full bg-[#151621] border border-white/[0.06] flex items-center justify-center text-[#D4D5E2] hover:text-white active:scale-95 transition-transform"
                    aria-label="Voltar"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onComplete}
                    className="text-xs text-[#6F7085] hover:text-white transition-colors px-1 py-2"
                  >
                    Pular
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setStep((s) => s + 1)}
                  className="inline-flex items-center gap-2.5 pl-6 pr-5 py-3.5 rounded-full bg-[#7C6CF6] hover:bg-[#8A7CF8] text-white text-sm font-medium shadow-[0_8px_24px_rgba(124,108,246,0.35)] active:scale-95 transition-colors"
                >
                  <span>Continuar</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              {/* Slim Bottom Progress Bar matching image_fbff1f79.png */}
              <div className="pt-2 flex justify-center">
                <div className="w-28 h-[5px] rounded-full bg-[#1C1D2B] overflow-hidden">
                  <motion.div
                    className="w-full h-full origin-left rounded-full bg-[#7C6CF6] will-change-transform"
                    initial={false}
                    animate={{ scaleX: step / 3 }}
                    transition={{ duration: 0.3 }}
                  />
                </div>
              </div>
            </div>
          </motion.div>
        )}

        {step === 4 && (
          <motion.div
            key="setup"
            initial={{ opacity: 0, x: 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -24 }}
            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            className="flex-1 min-h-[820px] px-6 pt-12 pb-10 flex flex-col justify-between bg-[#050507]"
          >
            <div className="space-y-8">
              <h1 className="text-[40px] leading-[1.1] font-bold tracking-tight text-white">
                Antes
                <br />
                de começar!
              </h1>

              {/* Block 1: Storage */}
              <section className="space-y-3">
                <div>
                  <h2 className="text-[19px] font-semibold text-white">
                    Acesso ao armazenamento
                  </h2>
                  <p className="text-[13px] text-[#8E8FA6] leading-snug mt-1">
                    O Sounder Music precisa de permissão do seu armazenamento para tocar suas músicas
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleRequestStorage}
                  className={`w-full py-4 px-5 rounded-full border flex items-center justify-center relative transition-colors active:scale-[0.99] ${
                    storageAllowed
                      ? 'bg-[#121D1A] border-[#5EE0B5]/40 text-[#5EE0B5]'
                      : 'bg-[#0E0E12] border-white/[0.1] text-white hover:bg-[#16161F]'
                  }`}
                >
                  <span className="absolute left-5 flex items-center justify-center text-[#8E8FA6]">
                    {storageAllowed ? (
                      <Check className="w-5 h-5 text-[#5EE0B5]" />
                    ) : (
                      <HardDrive className="w-5 h-5" />
                    )}
                  </span>
                  <span className="text-[16px] font-medium">
                    {storageAllowed ? 'Acesso permitido' : 'Permitir acesso'}
                  </span>
                </button>
              </section>

              {/* Block 2: Choose folder */}
              <section className="space-y-3">
                <div>
                  <h2 className="text-[19px] font-semibold text-white">Escolha a sua pasta</h2>
                  <p className="text-[13px] text-[#8E8FA6] leading-snug mt-1">
                    Escolha uma ou múltiplas pastas para vasculhar as suas músicas
                  </p>
                </div>

                <button
                  type="button"
                  onClick={onTriggerImportFolder}
                  className={`w-full py-4 px-5 rounded-full border flex items-center justify-center relative transition-colors active:scale-[0.99] ${
                    importedCount > 0
                      ? 'bg-[#141427] border-[#7C6CF6]/50 text-white'
                      : 'bg-[#0E0E12] border-white/[0.1] text-white hover:bg-[#16161F]'
                  }`}
                >
                  <span className="absolute left-5 flex items-center justify-center text-[#8E8FA6]">
                    <Folder className="w-5 h-5" fill="currentColor" />
                  </span>
                  <span className="text-[16px] font-medium">
                    {importedCount > 0
                      ? `${importedCount} ${importedCount === 1 ? 'música importada' : 'músicas importadas'}`
                      : 'Escolher pasta'}
                  </span>
                </button>
              </section>

              {/* Block 3: Notifications */}
              <section className="space-y-3">
                <div>
                  <h2 className="text-[19px] font-semibold text-white">Permita notificações</h2>
                  <p className="text-[13px] text-[#8E8FA6] leading-snug mt-1">
                    O app precisa ter acesso às suas notificações para poder ver acesso ao player fora da app
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => void handleRequestNotifications()}
                  className={`w-full py-4 px-5 rounded-full border flex items-center justify-center relative transition-colors active:scale-[0.99] ${
                    notifAllowed
                      ? 'bg-[#121D1A] border-[#5EE0B5]/40 text-[#5EE0B5]'
                      : 'bg-[#0E0E12] border-white/[0.1] text-white hover:bg-[#16161F]'
                  }`}
                >
                  <span className="absolute left-5 flex items-center justify-center text-[#8E8FA6]">
                    {notifAllowed ? (
                      <Check className="w-5 h-5 text-[#5EE0B5]" />
                    ) : (
                      <Bell className="w-5 h-5" fill="currentColor" />
                    )}
                  </span>
                  <span className="text-[16px] font-medium">
                    {notifAllowed ? 'Notificações ativadas' : 'Permitir Notificações'}
                  </span>
                </button>
              </section>
            </div>

            {/* Bottom Controls matching image_e6260d2a.png */}
            <div className="space-y-6 pt-8">
              <div className="flex items-center justify-between gap-4">
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="w-13 h-13 rounded-full bg-[#16161C] border border-white/[0.06] flex items-center justify-center text-white hover:bg-[#1F1F2B] active:scale-95 transition-all shrink-0"
                  aria-label="Voltar"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>

                <button
                  type="button"
                  onClick={onComplete}
                  className="px-7 py-3.5 rounded-full bg-[#191922] hover:bg-[#7C6CF6] border border-white/[0.08] text-white text-[17px] font-medium transition-colors active:scale-95"
                >
                  Começar a ouvir
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
