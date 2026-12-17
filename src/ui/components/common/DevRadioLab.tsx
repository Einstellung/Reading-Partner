import { useCallback, useEffect, useRef, useState } from "react";
import {
  createDuplexInput,
  type DuplexInputController,
  type TranscriptEntry,
} from "../../../radio-station";
import {
  createLongSpeechSession,
  createNativeSpeakSentence,
  voiceArbiter,
  voiceReadiness,
  type LongSpeechSession,
  type PlaybackRate,
  type PlayheadSnapshot,
  type VoiceLease,
} from "../../../voice";
import { cn } from "../lib/utils";
import { TranscriptStage } from "../transcript";
import { Button } from "../ui/button";
import { OVERLAY_Z, OverlayLayer } from "../ui/overlay";

interface LabLine {
  id: string;
  text: string;
}

const LAB_LINES: readonly LabLine[] = [
  {
    id: "lab-01",
    text: "欢迎来到《超越百岁》真机音频实测流，现在正在测试锁屏连续播音与随时开口打断。",
  },
  {
    id: "lab-02",
    text: "彼得·阿蒂亚把现代主流医学称为医学 2.0，它擅长急救和治疗急性病，却往往等到慢性病确诊才出手。",
  },
  {
    id: "lab-03",
    text: "而他提出的医学 3.0，核心是把战线提前几十年，在心血管、代谢、神经退行和癌症还没爆发前就介入。",
  },
  {
    id: "lab-04",
    text: "第一个关键区别在于区分寿命跨度和健康跨度，我们不想多活十年却躺在病床上，而是保持高质量行动能力。",
  },
  {
    id: "lab-05",
    text: "第二个支点是运动生理学，其中有氧基础的黄金标准被称为二区训练，也就是能说话但略微喘气的强度。",
  },
  {
    id: "lab-06",
    text: "二区训练能够直接提升线粒体数量与脂肪氧化效率，让细胞在老去时依然保有干净的能量代谢通路。",
  },
  {
    id: "lab-07",
    text: "第三个关键指标是最大摄氧量 VO2max，大规模队列研究显示，它和全因死亡率下降的相关性远高于传统体检指标。",
  },
  {
    id: "lab-08",
    text: "肌肉力量和肌肉量同样重要，特别是抓握力与离心控制，它们决定你八十岁时能不能稳稳抱起孙辈或自己提菜上楼。",
  },
  {
    id: "lab-09",
    text: "在营养策略上，书中反对教条式节食，主张围绕三大宏量元素和足量蛋白质，先守住瘦体重再谈热量缺口。",
  },
  {
    id: "lab-10",
    text: "睡眠则是被严重低估的修复开关，哪怕连续几天睡不好，胰岛素敏感性就会出现类似轻度代谢紊乱的下降。",
  },
  {
    id: "lab-11",
    text: "最后一步，作者提醒情绪健康才是健康跨度的底层意义，没有良好关系和心理恢复，活得再久也会失去重量。",
  },
  {
    id: "lab-12",
    text: "以上是全部实测句子，如果你在锁屏状态下开口提问，系统应立即停播、复述你的问题并原地继续往下讲。",
  },
];

const TRANSCRIPT_ENTRIES: TranscriptEntry[] = LAB_LINES.map((line, index) => ({
  id: line.id,
  index,
  text: line.text,
  groupKey: index < 6 ? "part-1" : "part-2",
}));

const QUEUED_SEGMENTS = LAB_LINES.map((line) => ({
  id: line.id,
  spokenText: line.text,
}));

const RATES: readonly PlaybackRate[] = [1, 1.2, 1.5];

export default function DevRadioLab() {
  const [open, setOpen] = useState(false);
  const [modeLabel, setModeLabel] = useState<"idle" | "duplex" | "playback-only">("idle");
  const [rate, setRate] = useState<PlaybackRate>(1);
  const [micRunning, setMicRunning] = useState(false);
  const [partial, setPartial] = useState("");
  const [lastUtterance, setLastUtterance] = useState("");
  const [playhead, setPlayhead] = useState<PlayheadSnapshot | null>(null);
  const [events, setEvents] = useState<string[]>([]);

  const sessionRef = useRef<LongSpeechSession | null>(null);
  const duplexRef = useRef<DuplexInputController | null>(null);
  const leaseRef = useRef<VoiceLease | null>(null);
  const replyAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const speakReplyRef = useRef(createNativeSpeakSentence());

  const pushLog = useCallback((msg: string) => {
    const now = new Date().toTimeString().slice(0, 8);
    setEvents((prev) => [`${now} · ${msg}`, ...prev].slice(0, 8));
  }, []);

  const stopAll = useCallback(async () => {
    replyAbortRef.current?.abort();
    replyAbortRef.current = null;

    const sess = sessionRef.current;
    sessionRef.current = null;
    if (sess) {
      await sess.stop().catch(() => {});
      await sess.dispose().catch(() => {});
    }

    const dup = duplexRef.current;
    duplexRef.current = null;
    if (dup) {
      await dup.stop().catch(() => {});
    }
    setMicRunning(false);
    setPartial("");

    const lease = leaseRef.current;
    leaseRef.current = null;
    if (lease) {
      await lease.release().catch(() => {});
    }

    setModeLabel("idle");
    setPlayhead(null);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      void stopAll();
    };
  }, [stopAll]);

  const startSession = useCallback(
    async (withDuplex: boolean, startIndex = 0, targetRate = rate) => {
      const ready = await voiceReadiness.ensureReady({
        source: "audiobook",
        onReady: () => {
          if (mountedRef.current) void startSession(withDuplex, startIndex, targetRate);
        },
      });
      if (!ready || !mountedRef.current) return;

      await stopAll();
      if (!mountedRef.current) return;

      setModeLabel(withDuplex ? "duplex" : "playback-only");
      pushLog(withDuplex ? "启动全双工长播 (allowBackground=true)" : "启动纯听长播 (.playback)");

      const sess = createLongSpeechSession({
        onSegmentStart: (idx, id) => {
          pushLog(`开始第 ${idx + 1} 句 (${id})`);
          void sess.updateNowPlaying({
            title: "超越百岁 · 真机音频实测",
            subtitle: withDuplex ? "后台全双工可打断模式" : "纯听后台模式",
            playing: true,
            rate: targetRate,
          });
        },
        onSegmentEnd: (idx) => {
          pushLog(`播完第 ${idx + 1} 句`);
        },
        onFinished: () => {
          pushLog("全部 12 句播报完成");
          setModeLabel("idle");
        },
        onRemote: (action) => {
          pushLog(`收到锁屏/线控指令: ${action}`);
          const snap = sess.getSnapshot();
          const resumeOrStart = () =>
            void sess.resume().then((ok) => {
              if (!ok && mountedRef.current && sessionRef.current === sess) {
                return sess.start(QUEUED_SEGMENTS, snap.index, snap.rate, { closed: true });
              }
            });
          if (action === "pause") void sess.pause();
          else if (action === "play") resumeOrStart();
          else if (action === "toggle") {
            if (snap.status === "playing") void sess.pause();
            else resumeOrStart();
          } else if (action === "next") {
            const nextIdx = Math.min(QUEUED_SEGMENTS.length - 1, snap.index + 1);
            void sess.start(QUEUED_SEGMENTS, nextIdx, snap.rate, { closed: true });
          } else if (action === "previous") {
            const prevIdx = Math.max(0, snap.index - 1);
            void sess.start(QUEUED_SEGMENTS, prevIdx, snap.rate, { closed: true });
          }
        },
        onInterruption: (state, shouldResume) => {
          pushLog(`系统打断 ${state} (shouldResume=${String(shouldResume)})`);
          if (state === "ended" && shouldResume) {
            const snap = sess.getSnapshot();
            void sess.start(QUEUED_SEGMENTS, snap.index, snap.rate, { closed: true });
          }
        },
        onRoutePause: (reason) => {
          pushLog(`音频路由断开自动暂停: ${reason}`);
        },
      });
      sessionRef.current = sess;
      sess.subscribe(() => {
        if (mountedRef.current && sessionRef.current === sess) {
          setPlayhead(sess.getSnapshot());
        }
      });

      if (withDuplex) {
        const dup = createDuplexInput({
          allowBackground: true,
          locale: "zh-CN",
          contextualStrings: ["超越百岁", "彼得阿蒂亚", "二区训练", "最大摄氧量"],
          onPartial: (text) => {
            if (mountedRef.current) setPartial(text);
          },
          onBargeIn: () => {
            pushLog("触发打断 (speech-stop)");
            void sess.pause({ hardStop: true });
          },
          onUtterance: (text) => {
            if (!mountedRef.current) return;
            setLastUtterance(text);
            pushLog(`识别定稿 (${text.length}字): ${text}`);
            const resumeIdx = sess.getSnapshot().index;
            void (async () => {
              await sess.pause({ hardStop: true });
              replyAbortRef.current?.abort();
              const ctrl = new AbortController();
              replyAbortRef.current = ctrl;
              try {
                await speakReplyRef.current(
                  `收到你的插话：${text}。现在恢复继续往下讲。`,
                  targetRate,
                  ctrl.signal,
                );
              } catch {
                return;
              }
              if (mountedRef.current && sessionRef.current === sess) {
                await sess.start(QUEUED_SEGMENTS, resumeIdx, targetRate, { closed: true });
              }
            })();
          },
          onStateChange: (running) => {
            if (mountedRef.current) setMicRunning(running);
            pushLog(`全双工状态: ${running ? "running" : "stopped"}`);
          },
          onError: (err) => {
            pushLog(`全双工报错: ${err.message}`);
          },
        });
        duplexRef.current = dup;
        const ok = await dup.start();
        if (!ok) {
          pushLog("未检测到原生全双工，仅运行播音");
        }
      } else {
        const lease = await voiceArbiter.acquire({
          owner: "radio",
          mode: "playback",
          onPreempt: () => sess.pause(),
        });
        if (!lease) {
          pushLog("声道被占用，无法起播");
          await stopAll();
          return;
        }
        leaseRef.current = lease;
      }

      await sess.updateNowPlaying({
        title: "超越百岁 · 真机音频实测",
        subtitle: withDuplex ? "后台全双工可打断模式" : "纯听后台模式",
        playing: true,
        rate: targetRate,
      });
      await sess.start(QUEUED_SEGMENTS, startIndex, targetRate, { closed: true });
    },
    [pushLog, rate, stopAll],
  );

  const activeIndex = Math.min(
    QUEUED_SEGMENTS.length - 1,
    Math.max(0, playhead?.index ?? 0),
  );
  const playing = playhead?.status === "playing";

  return (
    <>
      <button
        type="button"
        data-dev="radio-lab-trigger"
        onClick={() => setOpen(true)}
        className={cn(
          "fixed bottom-20 left-4 flex items-center gap-1.5 rounded-full border border-border bg-popover px-3.5 py-2 text-caption font-medium text-foreground shadow-overlay transition-transform active:scale-95",
          OVERLAY_Z.toast,
        )}
      >
        <span
          className={cn(
            "h-2 w-2 rounded-full",
            playing ? "bg-accent-line animate-pulse" : "bg-muted-foreground",
          )}
        />
        <span>{playing ? "音频实测 · 播音中" : "音频实测"}</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="真机音频实测台"
          data-dev="radio-lab-dialog"
          className={cn(
            "fixed inset-0 flex flex-col bg-background text-foreground",
            OVERLAY_Z.page,
          )}
        >
          <OverlayLayer />

          <header className="flex shrink-0 items-center justify-between border-b border-border-subtle bg-card px-4 pt-safe-4 pb-3">
            <div className="min-w-0">
              <div className="text-meta font-semibold text-accent-line">
                DEV AUDIO PROBE · OFFLINE FIXTURE
              </div>
              <h1 className="truncate text-headline font-semibold text-foreground">
                超越百岁 · 真机锁屏与全双工测试
              </h1>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setOpen(false)}
            >
              收起
            </Button>
          </header>

          <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border-faint bg-card px-4 py-3">
            <Button
              type="button"
              size="sm"
              variant={modeLabel === "duplex" ? "default" : "outline"}
              onClick={() => void startSession(true)}
              data-dev="radio-lab-start-duplex"
            >
              全双工开播（锁屏可开口）
            </Button>
            <Button
              type="button"
              size="sm"
              variant={modeLabel === "playback-only" ? "default" : "outline"}
              onClick={() => void startSession(false)}
              data-dev="radio-lab-start-playback"
            >
              纯听开播（.playback）
            </Button>
            {sessionRef.current && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const sess = sessionRef.current;
                    if (!sess) return;
                    const subtitle =
                      modeLabel === "duplex" ? "后台全双工可打断模式" : "纯听后台模式";
                    if (playing) {
                      void sess.pause();
                      void sess.updateNowPlaying({
                        title: "超越百岁 · 真机音频实测",
                        subtitle,
                        playing: false,
                        rate,
                      });
                    } else {
                      void sess.resume().then((ok) => {
                        if (!ok && mountedRef.current && sessionRef.current === sess) {
                          return sess.start(QUEUED_SEGMENTS, activeIndex, rate, { closed: true });
                        }
                      });
                      void sess.updateNowPlaying({
                        title: "超越百岁 · 真机音频实测",
                        subtitle,
                        playing: true,
                        rate,
                      });
                    }
                  }}
                >
                  {playing ? "暂停" : "继续"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => void stopAll()}
                >
                  停止
                </Button>
              </>
            )}

            <div className="ml-auto flex items-center gap-1 rounded-full border border-border-soft bg-muted-faint p-0.5">
              {RATES.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => {
                    setRate(r);
                    if (sessionRef.current && playing) {
                      void sessionRef.current.start(QUEUED_SEGMENTS, activeIndex, r, { closed: true });
                    }
                  }}
                  className={cn(
                    "rounded-full px-2 py-0.5 text-caption font-medium",
                    rate === r ? "bg-secondary text-accent-line" : "text-muted-foreground",
                  )}
                >
                  {r.toFixed(1)}x
                </button>
              ))}
            </div>
          </div>

          <div className="shrink-0 space-y-1.5 border-b border-border-faint bg-muted-faint px-4 py-2.5 text-caption">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span>
                状态：<strong className="text-foreground">{playhead?.status ?? "idle"}</strong>
              </span>
              <span>
                麦流：<strong className="text-foreground">{micRunning ? "开启 (后台保活)" : "关闭"}</strong>
              </span>
              <span>
                进度：<strong className="text-foreground">{activeIndex + 1} / {QUEUED_SEGMENTS.length}</strong>
              </span>
            </div>
            {(partial || lastUtterance) && (
              <div className="truncate text-accent-line">
                {partial ? `正在识别：${partial}` : `最近提问：${lastUtterance}`}
              </div>
            )}
            {events.length > 0 && (
              <div className="max-h-20 overflow-y-auto font-mono text-meta text-muted-foreground">
                {events.map((line, i) => (
                  <div key={i} className="truncate">
                    {line}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="min-h-0 flex-1 p-3">
            <TranscriptStage
              title="内置讲稿（离线直跑 · 无需导书或联网 LLM）"
              entries={TRANSCRIPT_ENTRIES}
              activeIndex={activeIndex}
              mode="progressive"
              playing={playing}
              rate={rate}
              playhead={playhead}
              onSeek={(idx) => {
                const sess = sessionRef.current;
                if (!sess) {
                  void startSession(true, idx);
                  return;
                }
                void sess.start(QUEUED_SEGMENTS, idx, rate, { closed: true });
              }}
            />
          </div>
        </div>
      )}
    </>
  );
}
