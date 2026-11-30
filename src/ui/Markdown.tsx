import ReactMarkdown from 'react-markdown'

const allowedElements = ['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'em', 'strong', 'blockquote', 'br']

export default function Markdown({ text }: { text: string }) {
  return <div className="markdown"><ReactMarkdown skipHtml allowedElements={allowedElements}>{text}</ReactMarkdown></div>
}
