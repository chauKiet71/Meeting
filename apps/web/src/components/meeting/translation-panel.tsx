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
import { Volume2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, errorMessage, formatTime } from '@/lib/api';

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
}

export function TranslationPanel({ code, privileged, config, chatConfig, interpreter, lines, showSource, onShowSourceChange, notify }: Props) {
  // Lựa chọn của chủ phòng khi phiên dịch đang tắt (để bật lên với cặp này)
  const [pair, setPair] = useState<Pair>(LANGUAGE_PAIRS[0]!);
  const [voice, setVoice] = useState(true);
  const [keywordsText, setKeywordsText] = useState('');
  const [busy, setBusy] = useState(false);
  const { volume, setVolume } = useInterpreterVolume(interpreter);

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
    } finally {
      setBusy(false);
    }
  }

  const enabled = config !== null;
  const status = !enabled ? null : interpreter ? 'AI đang nghe và dịch' : 'AI đang vào phòng…';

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

          <div className="mt-3 flex items-center gap-3 border-b border-line pb-3">
            <div className="flex-1">
              <b className="block text-sm font-semibold">AI phiên dịch</b>
              <small className="text-[12.5px] text-mist">{status ?? 'Dịch lời mỗi người sau khi nói xong'}</small>
            </div>
            <Switch label="AI phiên dịch" checked={enabled} disabled={busy} onCheckedChange={(v) => apply({ enabled: v })} />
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
          {!enabled && <p className="text-sm text-mist">Chủ phòng chưa bật AI phiên dịch.</p>}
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
