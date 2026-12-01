import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
import Avatar from '../ui/Avatar';
import { fullName } from '../../lib/format';
import { playingWhen, placeLabel } from '../../lib/feed';
import { addComment } from '../../api/feed';
import { useUI } from '../../context/UIContext';

// One tap to wish a friend luck. It's a comment on their registration, so it
// stays on the post when the result lands and they get a notification.
function GoodLuck({ item }) {
  const { toast } = useUI();
  const [state, setState] = useState('idle');
  if (item.commentedByMe && state === 'idle') return null;
  const send = async () => {
    setState('sending');
    try {
      await addComment(item.id, 'Good luck!');
      setState('sent');
    } catch (e) {
      setState('idle');
      toast(e.message, { type: 'error' });
    }
  };
  if (state === 'sent') {
    return (
      <span className="playing-sent" role="status">
        <Check size={16} aria-hidden="true" /> Sent
      </span>
    );
  }
  return (
    <button
      type="button"
      className="btn btn-ghost btn-sm playing-luck"
      onClick={send}
      disabled={state === 'sending'}
      aria-label={`Wish ${fullName(item.profile)} good luck`}
    >
      Good luck
    </button>
  );
}

function Row({ item }) {
  const t = item.tournament;
  const where = placeLabel(t);
  const when = playingWhen(t.date);
  return (
    <li className="playing-row">
      <Link to={`/posts/${item.id}`} className="playing-link">
        <Avatar profile={item.profile} id={item.userId} size={36} />
        <span className="grow">
          {/* When sits after the name on wider screens and leads the last
              line on phones, so it never gets cut off. */}
          <span className="playing-who">
            <strong>{item.isMine ? 'You' : fullName(item.profile)}</strong>
            <span className="playing-when is-wide faint"> · {when}</span>
          </span>
          <span className="playing-detail muted">
            <span className="playing-what">{t.tournament_name}</span>
            <span className={`playing-where${where ? '' : ' is-empty'}`}>
              <span className="playing-when is-narrow">{when}{where ? ' · ' : ''}</span>
              {where}
            </span>
          </span>
        </span>
      </Link>
      {!item.isMine && <GoodLuck item={item} />}
    </li>
  );
}

/** Who's in a tournament right now and who's playing soon, above the feed. */
export default function PlayingNow({ now, next, moreNext = 0 }) {
  if (!now.length && !next.length) return null;
  return (
    <section className="panel panel-flush playing" aria-label="Who's playing">
      {now.length > 0 && (
        <div className="playing-group">
          <div className="panel-head"><h2>Playing now</h2></div>
          <ul className="list">{now.map((item) => <Row key={item.id} item={item} />)}</ul>
        </div>
      )}
      {next.length > 0 && (
        <div className="playing-group">
          <div className="panel-head"><h2>Up next</h2></div>
          <ul className="list">{next.map((item) => <Row key={item.id} item={item} />)}</ul>
          {moreNext > 0 && <p className="playing-more faint">{moreNext} more in the next two weeks</p>}
        </div>
      )}
    </section>
  );
}
