// Reading one saved article from a topic (docs/21, store-and-display slice).
// Read-only: no ask, no highlights, no feedback logging. The prose look is
// proseCss.

import { useEffect, useMemo, useState } from "react";
import { useT } from "../../../i18n";
import { ARTICLE_PROSE_CLASS, ARTICLE_PROSE_CSS, hideBrokenImage } from "../markdown/proseCss";
import { articleHtmlForWebview } from "../../../platform/app/image-proxy";
import { handleDelegatedLinkClick } from "../../../platform/app/external-link";
import {
  formatPublishedAt,
  loadSavedArticleBody,
  NO_ARTICLE_BODY,
  type SavedArticle,
  type SavedArticleBody,
} from "../../../reading/saved/saved-articles";
import { IconChevronLeft } from "../base/icons";
import { Button } from "../ui/button";
import { Skeleton } from "../ui/skeleton";

export default function SavedArticleView({
  article,
  onBack,
  backLabel,
}: {
  article: SavedArticle;
  onBack: () => void;
  // What Back leads to. The library opens this from a topic; the phone opens it
  // from the list of kept articles, and the button has to say so. Defaults to
  // "Topic" (library.savedArticle.backDefault) when the caller leaves it out.
  backLabel?: string;
}) {
  const t = useT();
  const published = formatPublishedAt(article.publishedAt);
  // The body is its own file (docs/21), so opening the article is what reads it.
  // Null until it has answered: "no body was saved with this article" is a claim
  // about the record, not the state of a read still running.
  const [body, setBody] = useState<SavedArticleBody | null>(null);
  useEffect(() => {
    let live = true;
    setBody(null);
    loadSavedArticleBody(article)
      .then((b) => live && setBody(b))
      .catch(() => live && setBody(NO_ARTICLE_BODY));
    return () => {
      live = false;
    };
  }, [article]);
  // The stored HTML keeps the original image URLs; the img: proxy is applied on
  // the way to the webview (docs/pitfall/30), with the saved article's own URL
  // as the Referer the image hosts ask for.
  const html = useMemo(
    () => (body === null ? "" : articleHtmlForWebview(body.html, article.url)),
    [body, article.url],
  );
  return (
    <div className="animate-page-fade absolute inset-0 overflow-y-auto bg-page">
      <style>{ARTICLE_PROSE_CSS}</style>
      <div className="mx-auto flex w-full max-w-[46rem] flex-col px-4 py-5 sm:px-6 sm:py-8">
        <div className="sticky top-0 z-10 -mx-4 mb-4 flex items-center gap-2 border-b border-border-subtle bg-page/85 px-4 py-2 backdrop-blur sm:-mx-6 sm:mb-6 sm:gap-3 sm:px-6 sm:py-3">
          <Button variant="subtle" size="chip" className="gap-1 rounded-full pl-2 pr-3" onClick={onBack}>
            <IconChevronLeft size={15} />
            <span>{backLabel ?? t("library.savedArticle.backDefault")}</span>
          </Button>
          {article.sourceName && (
            <span className="text-[12px] text-faint-foreground">{article.sourceName}</span>
          )}
          {published && <span className="text-[12px] text-faint-foreground">{published}</span>}
        </div>

        <h1 className="m-0 mb-4 font-display text-[22px] font-semibold leading-tight text-foreground sm:mb-6 sm:text-[26px]">
          {article.title}
        </h1>

        {article.summaryOnly && (
          <p className="mb-6 rounded-lg border border-status-warning-border bg-status-warning-bg px-3 py-2 text-ui leading-relaxed text-status-warning">
            {t("library.savedArticle.summaryOnlyNote")}
          </p>
        )}

        {body === null ? (
          <div className="flex flex-col gap-3 py-2" aria-hidden="true" data-placeholder="article-body">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-11/12" />
            <Skeleton className="h-4 w-5/6" />
            <Skeleton className="mt-3 h-4 w-full" />
            <Skeleton className="h-4 w-10/12" />
            <Skeleton className="h-4 w-3/4" />
          </div>
        ) : html ? (
          <div
            className={ARTICLE_PROSE_CLASS}
            onErrorCapture={(e) => hideBrokenImage(e.target)}
            // The links in here are injected HTML, so one delegated listener is
            // what sends them to the system browser (docs/pitfall/94).
            onClick={handleDelegatedLinkClick}
            dangerouslySetInnerHTML={{ __html: html }}
          />
        ) : body.text ? (
          <div className={`${ARTICLE_PROSE_CLASS} whitespace-pre-wrap`}>{body.text}</div>
        ) : (
          <p className="my-3.5 text-[15px] leading-relaxed text-faint-foreground">
            {t("library.savedArticle.noBody")}
          </p>
        )}

        <div className="mt-8 border-t border-border-subtle pt-4 text-[12px] text-faint-foreground sm:mt-10">{article.url}</div>
      </div>
    </div>
  );
}
