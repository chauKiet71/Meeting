'use client';

import {
  LANGUAGE_PAIRS,
  LANGUAGES,
  type ChatTranslationConfig,
  type LanguageCode,
  type TranslationConfig,
  type TranslationLine,
} from '@gg-meet/shared';
import { useInterpreterVolume } from '@gg-meet/meeting-core';
import { cn, hasCjk, LangChip, Switch } from '@gg-meet/ui-web';
import type { RemoteParticipant } from 'livekit-client';
import { CircleCheck, Clock, Copy, ExternalLink, Lock, PauseCircle, Send, Volume2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ApiError } from '@gg-meet/api-client';
import { api, errorMessage, formatTime } from '@/lib/api';
import { formatCountdown, type TranslationQuota } from './use-translation-quota';

/** Link Zalo của bộ phận hỗ trợ, vd. https://zalo.me/0912345678 */
const SUPPORT_ZALO_URL = process.env.NEXT_PUBLIC_SUPPORT_ZALO_URL;
/** Đã xem thông báo thời gian dùng thử (chỉ hiện một lần) */
const TRIAL_ACK_KEY = 'gg-meet:translation-trial-ack';

type Pair = readonly [LanguageCode, LanguageCode];

const pairLabel = ([a, b]: Pair) => `${LANGUAGES[a].label} – ${LANGUAGES[b].label}`;
/** Tách từ khoá: mỗi dòng hoặc mỗi dấu phẩy một từ, bỏ trùng */
const parseKeywords = (raw: string) =>
  [...new Set(raw.split(/[,\n，、;；]/).map((k) => k.trim().slice(0, 60)).filter(Boolean))].slice(0, 100);

const DOT: Record<LanguageCode, string> = { vi: 'bg-lang-vi', zh: 'bg-lang-zh', en: 'bg-lang-en', ja: 'bg-lang-ja' };

interface Props {
  code: string;
  privileged: boolean;
  config: TranslationConfig | null;
  chatConfig: ChatTranslationConfig | null;
  interpreter: RemoteParticipant | undefined;
  lines: TranslationLine[];
  showSource: boolean;
  onShowSourceChange: (v: boolean) => void;
  notify: (msg: string) => void;
  quota: TranslationQuota;
  /** AI phiên dịch bị dừng vì chủ phòng hết thời gian */
  paused: boolean;
}

export function TranslationPanel({
  code,
  privileged,
  config,
  chatConfig,
  interpreter,
  lines,
  showSource,
  onShowSourceChange,
  notify,
  quota,
  paused,
}: Props) {
  // Lựa chọn của chủ phòng khi phiên dịch đang tắt (để bật lên với cặp này)
  const [pair, setPair] = useState<Pair>(LANGUAGE_PAIRS[0]!);
  const [voice, setVoice] = useState(true);
  const [keywordsText, setKeywordsText] = useState('');
  const [busy, setBusy] = useState(false);
  const { volume, setVolume } = useInterpreterVolume(interpreter);
  // Đang hỏi xác nhận thời gian dùng thử trước khi bật
  const [confirmTrial, setConfirmTrial] = useState(false);
  // Đã bấm gửi yêu cầu nâng cấp: hiện tin nhắn đã sao chép
  const [upgradeText, setUpgradeText] = useState<string | null>(null);

  useEffect(() => {
    if (config) {
      setPair([config.languageA, config.languageB]);
      setVoice(config.voice);
      setKeywordsText((config.keywords ?? []).join(', '));
    } else if (chatConfig) {
      setPair([chatConfig.languageA, chatConfig.languageB]);
    }
  }, [config, chatConfig]);

  async function applyChat(next: { enabled: boolean; pair?: Pair }) {
    const p = next.pair ?? pair;
    setBusy(true);
    try {
      await api.rooms.setChatTranslation(code, { enabled: next.enabled, languageA: p[0], languageB: p[1] });
      if (!chatConfig && next.enabled) notify(`Đã bật dịch tin nhắn chat ${pairLabel(p)}`);
      else if (chatConfig && !next.enabled) notify('Đã tắt dịch tin nhắn chat');
    } catch (e) {
      notify(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  /** Đổi cặp ngôn ngữ: áp dụng cho cả AI giọng nói và dịch chat nếu đang bật */
  async function changePair(p: Pair) {
    await apply({ enabled, pair: p });
    if (chatConfig) await applyChat({ enabled: true, pair: p });
  }

  async function apply(next: { enabled: boolean; pair?: Pair; voice?: boolean }) {
    const p = next.pair ?? pair;
    const v = next.voice ?? voice;
    const keywords = parseKeywords(keywordsText);
    setPair(p);
    setVoice(v);
    // Đang tắt mà chỉ đổi lựa chọn thì chưa cần gọi api
    if (!next.enabled && !config) return;
    setBusy(true);
    try {
      await api.rooms.setTranslation(code, { enabled: next.enabled, languageA: p[0], languageB: p[1], voice: v, keywords });
      if (!config && next.enabled) notify(`Đã bật AI phiên dịch ${pairLabel(p)}`);
      else if (config && !next.enabled) notify('Đã tắt AI phiên dịch');
      else notify('Đã cập nhật phiên dịch');
    } catch (e) {
      notify(errorMessage(e));
      // 402: hết thời gian dùng, tải lại để hiện thẻ nâng cấp
      if (e instanceof ApiError && e.status === 402) quota.refresh();
    } finally {
      setBusy(false);
    }
  }

  const limitSec = quota.quota?.limitSec ?? null;
  const trialMinutes = Math.round((limitSec ?? 0) / 60);

  /** Bật lần đầu với tài khoản dùng thử: hỏi xác nhận trước */
  function toggleTranslation(v: boolean) {
    if (v && limitSec !== null && !localStorage.getItem(TRIAL_ACK_KEY)) {
      setConfirmTrial(true);
      return;
    }
    void apply({ enabled: v });
  }

  async function copyUpgrade(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      notify('Đã sao chép thông tin tài khoản');
    } catch {
      notify('Không sao chép được, hãy chép tay tin nhắn bên dưới');
    }
  }

  /** Sao chép email rồi mở Zalo hỗ trợ ở tab mới */
  async function requestUpgrade() {
    const text = [
      'Tôi muốn nâng cấp AI phiên dịch.',
      quota.quota?.hostEmail ? `Email: ${quota.quota.hostEmail}` : `Mã phòng: ${code}`,
    ].join('\n');
    setUpgradeText(text);
    // Mở tab trước khi chờ sao chép, để trình duyệt không chặn cửa sổ bật lên
    if (SUPPORT_ZALO_URL) window.open(SUPPORT_ZALO_URL, '_blank', 'noopener,noreferrer');
    await copyUpgrade(text);
    if (!SUPPORT_ZALO_URL) notify('Chưa cấu hình link Zalo hỗ trợ (NEXT_PUBLIC_SUPPORT_ZALO_URL)');
  }

  const enabled = config !== null;
  const status = !enabled ? null : interpreter ? 'AI đang nghe và dịch' : 'AI đang vào phòng…';
  const exhausted = quota.exhausted && !enabled;

  return (
    <div className="flex-1 overflow-y-auto px-4 py-3.5">
      {privileged ? (
        <>
          <span className="block text-[13px] font-semibold">Chọn ngôn ngữ</span>
          <div role="radiogroup" aria-label="Chọn ngôn ngữ" className="mt-2 grid grid-cols-2 gap-2">
            {LANGUAGE_PAIRS.map((p) => {
              const checked = p[0] === pair[0] && p[1] === pair[1];
              return (
                <button
                  key={p.join('-')}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  disabled={busy}
                  onClick={() => !checked && void changePair(p)}
                  className={cn(
                    'flex flex-col gap-1.5 rounded-xl border-[1.5px] p-3 text-left text-[13.5px] font-semibold',
                    checked ? 'border-paper bg-ink-3' : 'border-line hover:border-mist',
                  )}
                >
                  <span className="flex gap-1">
                    <i className={cn('size-2.5 rounded-full', DOT[p[0]])} />
                    <i className={cn('size-2.5 rounded-full', DOT[p[1]])} />
                  </span>
                  {pairLabel(p)}
                </button>
              );
            })}
          </div>

          <div className="mt-3 border-b border-line pb-3">
            <div className={cn('flex items-center gap-3', exhausted && 'opacity-50')}>
              <div className="flex-1">
                <b className="flex items-center gap-2 text-sm font-semibold">
                  AI phiên dịch
                  {limitSec !== null && <TrialChip remainingSec={quota.remainingSec ?? 0} running={enabled} />}
                </b>
                <small className={cn('text-[12.5px]', enabled && interpreter ? 'text-ok' : 'text-mist')}>
                  {exhausted ? 'Đã tắt' : (status ?? 'Dịch lời mỗi người sau khi nói xong')}
                </small>
              </div>
              <Switch label="AI phiên dịch" checked={enabled} disabled={busy || exhausted} onCheckedChange={toggleTranslation} />
            </div>

            {confirmTrial && (
              <div role="alertdialog" aria-labelledby="trial-title" className="mt-3 rounded-xl border border-line bg-ink-2 p-3">
                <b id="trial-title" className="flex items-center gap-1.5 text-sm font-semibold">
                  <Clock size={16} aria-hidden />
                  Bạn có {trialMinutes} phút dùng thử
                </b>
                <p className="mt-1 text-[12.5px] text-mist">
                  Thời gian tính từ lúc bật phiên dịch, kể cả khi không ai nói. Hết thời gian, phiên dịch tự tắt.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    localStorage.setItem(TRIAL_ACK_KEY, '1');
                    setConfirmTrial(false);
                    void apply({ enabled: true });
                  }}
                  className="mt-3 w-full rounded-lg bg-paper py-2 text-[13px] font-semibold text-ink"
                >
                  Bắt đầu dùng thử
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmTrial(false)}
                  className="mt-1.5 w-full rounded-lg border border-line py-2 text-[13px] font-semibold"
                >
                  Để sau
                </button>
              </div>
            )}

            {enabled && limitSec !== null && (
              <TrialMeter limitSec={limitSec} remainingSec={quota.remainingSec ?? 0} onUpgrade={() => void requestUpgrade()} />
            )}

            {exhausted && (
              <div className="mt-3 rounded-xl border border-line bg-ink-2 p-3">
                {upgradeText ? (
                  <>
                    <b className="flex items-center gap-1.5 text-sm font-semibold">
                      <CircleCheck size={16} className="text-ok" aria-hidden />
                      Đang mở Zalo hỗ trợ
                    </b>
                    <p className="mt-1 text-[12.5px] text-mist">Đã sao chép tin nhắn dưới đây. Dán vào khung chat Zalo rồi gửi.</p>
                    <pre className="mt-2 rounded-lg border border-dashed border-line bg-ink px-3 py-2 font-sans text-[12.5px] whitespace-pre-wrap">
                      {upgradeText}
                    </pre>
                    <button
                      type="button"
                      onClick={() => void copyUpgrade(upgradeText)}
                      className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-line py-2 text-[13px] font-semibold"
                    >
                      <Copy size={15} aria-hidden />
                      Sao chép lại
                    </button>
                    <button
                      type="button"
                      onClick={() => void requestUpgrade()}
                      className="mt-1.5 w-full text-center text-[12.5px] text-mist underline"
                    >
                      Mở lại Zalo
                    </button>
                  </>
                ) : (
                  <>
                    <b className="flex items-center gap-1.5 text-sm font-semibold">
                      <Lock size={16} aria-hidden />
                      Đã dùng hết {trialMinutes} phút dùng thử
                    </b>
                    <p className="mt-1 text-[12.5px] text-mist">
                      Nhắn bộ phận hỗ trợ qua Zalo để nâng cấp tài khoản và dùng tiếp AI phiên dịch.
                    </p>
                    <button
                      type="button"
                      onClick={() => void requestUpgrade()}
                      className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg bg-paper py-2 text-[13px] font-semibold text-ink"
                    >
                      <Send size={15} aria-hidden />
                      Gửi yêu cầu nâng cấp
                      <ExternalLink size={14} aria-hidden />
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="mt-3 flex items-center gap-3 border-b border-line pb-3">
            <div className="flex-1">
              <b className="block text-sm font-semibold">Dịch tin nhắn chat</b>
              <small className="text-[12.5px] text-mist">Bản dịch hiện bên dưới mỗi tin nhắn, theo ngôn ngữ đã chọn ở trên</small>
            </div>
            <Switch
              label="Dịch tin nhắn chat"
              checked={chatConfig !== null}
              disabled={busy}
              onCheckedChange={(v) => applyChat({ enabled: v })}
            />
          </div>

          <form
            className="mt-3 border-b border-line pb-3"
            onSubmit={(e) => {
              e.preventDefault();
              void apply({ enabled });
            }}
          >
            <label htmlFor="interpreter-keywords" className="block text-sm font-semibold">
              Từ khoá của buổi họp
            </label>
            <small id="interpreter-keywords-hint" className="block text-[12.5px] text-mist">
              Mã sản phẩm, tên người, tên công ty… cách nhau bằng dấu phẩy. AI sẽ nghe đúng và giữ nguyên khi dịch.
            </small>
            <textarea
              id="interpreter-keywords"
              aria-describedby="interpreter-keywords-hint"
              rows={2}
              value={keywordsText}
              onChange={(e) => setKeywordsText(e.target.value)}
              placeholder="AB-305, Homi, 张经理"
              className="mt-2 w-full resize-y rounded-lg border border-line bg-ink-2 px-3 py-2 text-[13.5px] placeholder:text-mist focus:border-mist"
            />
            {enabled && (
              <button
                type="submit"
                disabled={busy || parseKeywords(keywordsText).join(',') === (config?.keywords ?? []).join(',')}
                className="mt-2 rounded-lg bg-paper px-3 py-1.5 text-[13px] font-semibold text-ink disabled:opacity-40"
              >
                Lưu từ khoá
              </button>
            )}
          </form>

          <div className="mt-3 flex items-center gap-3 border-b border-line pb-3">
            <div className="flex-1">
              <b className="block text-sm font-semibold">Đọc to bản dịch</b>
              <small className="text-[12.5px] text-mist">Tắt thì chỉ hiện phụ đề</small>
            </div>
            <Switch label="Đọc to bản dịch" checked={voice} disabled={busy} onCheckedChange={(v) => apply({ enabled, voice: v })} />
          </div>
        </>
      ) : (
        <>
          {!enabled &&
            (paused ? (
              <div className="flex items-start gap-2.5 rounded-xl border border-line bg-ink-2 p-3">
                <PauseCircle size={18} className="mt-0.5 shrink-0 text-mist" aria-hidden />
                <div>
                  <b className="block text-sm font-semibold">Phiên dịch đã tạm dừng</b>
                  <small className="text-[12.5px] text-mist">Chủ phòng sẽ bật lại khi sẵn sàng.</small>
                </div>
              </div>
            ) : (
              <p className="text-sm text-mist">Chủ phòng chưa bật AI phiên dịch.</p>
            ))}
          {chatConfig && (
            <p className="mb-3 text-sm">
              Tin nhắn chat đang được dịch <b>{pairLabel([chatConfig.languageA, chatConfig.languageB])}</b>
            </p>
          )}
        </>
      )}

      {enabled && (
        <>
          {!privileged && (
            <p className="mb-1 text-sm">
              Đang dịch <b>{pairLabel([config.languageA, config.languageB])}</b>
              <small className="block text-[12.5px] text-mist">{status}</small>
            </p>
          )}
          {config.voice && (
            <label className="mt-4 block">
              <span className="text-[13px] font-semibold">Âm lượng giọng AI (chỉ ở máy bạn)</span>
              <span className="mt-2 flex items-center gap-2.5">
                <Volume2 size={18} className="text-mist" aria-hidden />
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={volume}
                  onChange={(e) => setVolume(Number(e.target.value))}
                  className="flex-1 accent-lang-vi"
                />
              </span>
            </label>
          )}
          <div className="mt-3 flex items-center gap-3 border-b border-line pb-3">
            <div className="flex-1">
              <b className="block text-sm font-semibold">Hiện câu gốc</b>
              <small className="text-[12.5px] text-mist">Câu gốc hiện nhỏ phía trên câu dịch</small>
            </div>
            <Switch label="Hiện câu gốc" checked={showSource} onCheckedChange={onShowSourceChange} />
          </div>

          <h3 className="mt-4 mb-2 text-[13px] font-semibold">Đã dịch ({lines.length})</h3>
          {lines.length === 0 && <p className="text-[13px] text-mist">Chưa có câu nào. AI dịch sau khi mỗi người nói xong.</p>}
          <ol className="space-y-3">
            {[...lines].reverse().map((l) => (
              <li key={l.id} className="text-[13px]">
                <div className="flex items-center gap-2 text-mist">
                  <b className={cn('font-semibold text-paper', hasCjk(l.speakerName) && 'font-zh')}>{l.speakerName}</b>
                  {formatTime(l.createdAt)}
                </div>
                <p className={cn('text-mist', hasCjk(l.sourceText) && 'font-zh')}>
                  <LangChip tone={l.sourceLang} className="mr-1.5">
                    {LANGUAGES[l.sourceLang].short}
                  </LangChip>
                  {l.sourceText}
                </p>
                <p className={cn('mt-0.5', hasCjk(l.translatedText) && 'font-zh')}>
                  <LangChip tone={l.targetLang} className="mr-1.5">
                    {LANGUAGES[l.targetLang].short}
                  </LangChip>
                  {l.translatedText || <span className="text-mist">Đang dịch…</span>}
                </p>
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}

/** Nhãn cạnh tên "AI phiên dịch": đếm ngược khi đang chạy, vàng khi còn dưới 1 phút, đỏ khi hết */
function TrialChip({ remainingSec, running }: { remainingSec: number; running: boolean }) {
  const tone =
    remainingSec === 0 ? 'bg-danger text-white' : running && remainingSec <= 60 ? 'bg-lang-vi text-ink' : 'bg-ink-3 text-paper';
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-medium', tone)}>
      {remainingSec === 0 ? (
        'Hết lượt'
      ) : running ? (
        <>
          <Clock size={12} aria-hidden />
          <span className="sr-only">Thời gian dùng thử còn</span>
          {formatCountdown(remainingSec)}
        </>
      ) : (
        'Dùng thử'
      )}
    </span>
  );
}

function TrialMeter({ limitSec, remainingSec, onUpgrade }: { limitSec: number; remainingSec: number; onUpgrade: () => void }) {
  const used = limitSec - remainingSec;
  const low = remainingSec <= 60;
  return (
    <div className="mt-3">
      <div className="flex justify-between text-[12px]">
        <span>Thời gian dùng thử</span>
        <span className={low ? 'text-lang-vi' : 'text-mist'}>
          {formatCountdown(used)} / {formatCountdown(limitSec)}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label="Thời gian dùng thử đã dùng"
        aria-valuemin={0}
        aria-valuemax={limitSec}
        aria-valuenow={used}
        className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-ink-3"
      >
        <i
          className={cn('block h-full transition-[width] duration-1000 ease-linear', low ? 'bg-lang-vi' : 'bg-ok')}
          style={{ width: `${Math.min(100, (used / limitSec) * 100)}%` }}
        />
      </div>
      <small className="mt-1.5 block text-[12px] text-mist">
        Cần dùng lâu hơn?{' '}
        <button type="button" onClick={onUpgrade} className="text-paper underline">
          Nâng cấp qua Zalo
        </button>
      </small>
    </div>
  );
}
