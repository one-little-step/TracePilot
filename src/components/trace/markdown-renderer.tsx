"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useState, memo } from "react";
import { Check, Copy } from "lucide-react";

export const MarkdownRenderer = memo(function MarkdownRenderer({ content }: { content: string }) {
  return (
    <div className="markdown-content text-xs leading-relaxed">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ children }) => <h3 className="text-sm font-bold mt-3 mb-1.5 first:mt-0">{children}</h3>,
          h2: ({ children }) => <h3 className="text-sm font-bold mt-3 mb-1.5 first:mt-0">{children}</h3>,
          h3: ({ children }) => <h4 className="text-xs font-bold mt-2 mb-1 first:mt-0">{children}</h4>,
          h4: ({ children }) => <h4 className="text-xs font-semibold mt-2 mb-1 first:mt-0">{children}</h4>,
          p: ({ children }) => <p className="my-1.5 first:mt-0 last:mb-0">{children}</p>,
          strong: ({ children }) => <strong className="font-bold">{children}</strong>,
          em: ({ children }) => <em className="italic">{children}</em>,
          ul: ({ children }) => <ul className="list-disc pl-4 my-1.5 space-y-0.5">{children}</ul>,
          ol: ({ children }) => <ol className="list-decimal pl-4 my-1.5 space-y-0.5">{children}</ol>,
          li: ({ children }) => <li className="text-xs">{children}</li>,
          a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer" className="text-blue-600 dark:text-blue-400 underline hover:opacity-80">{children}</a>,
          blockquote: ({ children }) => <blockquote className="border-l-2 border-border pl-2 my-1.5 italic text-muted-foreground">{children}</blockquote>,
          code: ({ className, children, ...props }: any) => {
            const isBlock = className?.includes("language-") || String(children).includes("\n");
            if (isBlock) return <CodeBlock className={className}>{String(children)}</CodeBlock>;
            return <code className="px-1 py-0.5 rounded bg-muted/80 text-[10px] font-mono text-emerald-600 dark:text-emerald-400" {...props}>{children}</code>;
          },
          pre: ({ children }) => <>{children}</>,
          table: ({ children }) => <div className="overflow-x-auto my-2"><table className="text-[10px] border-collapse">{children}</table></div>,
          thead: ({ children }) => <thead className="bg-muted/60">{children}</thead>,
          th: ({ children }) => <th className="border border-border px-1.5 py-1 text-left font-semibold">{children}</th>,
          td: ({ children }) => <td className="border border-border px-1.5 py-1">{children}</td>,
          hr: () => <hr className="border-border my-2" />,
          input: ({ checked, ...props }: any) => <input type="checkbox" checked={checked} readOnly className="mr-1 h-3 w-3 accent-emerald-500" {...props} />,
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
});

function CodeBlock({ className, children }: { className?: string; children: string }) {
  const [copied, setCopied] = useState(false);
  const lang = className?.replace("language-", "") || "";
  return (
    <div className="relative my-2 group">
      <div className="flex items-center justify-between bg-slate-800 text-slate-300 text-[9px] px-2 py-0.5 rounded-t-md">
        <span className="font-mono">{lang || "code"}</span>
        <button onClick={() => { navigator.clipboard.writeText(children); setCopied(true); setTimeout(() => setCopied(false), 1500); }} className="opacity-60 hover:opacity-100 flex items-center gap-0.5">
          {copied ? <Check className="h-2.5 w-2.5" /> : <Copy className="h-2.5 w-2.5" />}
          {copied ? "copied" : "copy"}
        </button>
      </div>
      <pre className="bg-slate-900 text-slate-100 text-[10px] p-2 rounded-b-md overflow-x-auto whitespace-pre-wrap break-words" style={{ overflowWrap: "anywhere" }}>
        <code className={className}>{children}</code>
      </pre>
    </div>
  );
}
