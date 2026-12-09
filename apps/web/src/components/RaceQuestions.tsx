import { useState } from 'react'
import { useCopy, type RuleText } from '../copy/index.ts'
import { Icon, Modal, Rule } from './ui.tsx'

export function RaceQuestionsEntry() {
  const t = useCopy()
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        className="questions-trigger"
        aria-label={t.help}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <span className="questions-full">{t.help}</span>
        <span className="questions-short" aria-hidden="true">{t.questionsShort}</span>
      </button>
      {open && <RaceQuestions close={() => setOpen(false)} />}
    </>
  )
}

export function RaceQuestions({ close }: { close: () => void }) {
  const t = useCopy()
  const sections: { title: string; questions: [string, RuleText[]][] }[] = [
    {
      title: t.questionsBefore,
      questions: [
        [t.howStart, [t.startRule]],
        [t.howWin, [t.window, t.blockExample, t.tagNote]],
        [t.howCollection, [t.collectionRule]],
        [t.howLookup, [t.lookupRule]],
      ],
    },
    {
      title: t.questionsResults,
      questions: [
        [t.howConfirm, [t.confirmRule]],
        [t.howSplit, [t.payRule, t.splitExample]],
        [t.howFee, [t.operatorRule]],
        [t.howCarry, [t.carryRule, t.refRule, t.readyRule]],
      ],
    },
    {
      title: t.questionsRefunds,
      questions: [
        [t.howMissing, [t.independent, t.missRule]],
        [t.howLateProof, [t.waitRule]],
      ],
    },
  ]
  return (
    <Modal title={t.help} close={close}>
      {sections.map(({ title, questions }) => (
        <section className="race-questions" key={title}>
          <h3>{title}</h3>
          {questions.map(([question, answers]) => (
            <details className="fold" key={question}>
              <summary>{question}<Icon name="down" size={16} /></summary>
              {answers.map((answer) => <p key={answer.text}><Rule r={answer} /></p>)}
            </details>
          ))}
        </section>
      ))}
    </Modal>
  )
}
