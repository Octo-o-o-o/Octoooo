import micro from './brand/A-micro-color.svg';
import microReverse from './brand/A-micro-reverse.svg';
import microMono from './brand/A-micro-mono-black.svg';
import small from './brand/A-small-color.svg';
import smallReverse from './brand/A-small-reverse.svg';
import smallMono from './brand/A-small-mono-black.svg';
import compact from './brand/A-compact-color.svg';
import compactReverse from './brand/A-compact-reverse.svg';
import compactMono from './brand/A-compact-mono-black.svg';
import standard from './brand/A-standard-color.svg';
import standardReverse from './brand/A-standard-reverse.svg';
import standardMono from './brand/A-standard-mono-black.svg';
import './brand-mark.css';

/** Select geometry by logical CSS size; image density never changes its role. */
export function BrandMark({size=32,label}:{size?:number;label?:string}){
 const role=size<=24?'micro':size<=32?'small':size<=64?'compact':'standard';
 const variants={micro:[micro,microReverse,microMono],small:[small,smallReverse,smallMono],compact:[compact,compactReverse,compactMono],standard:[standard,standardReverse,standardMono]}[role]!;
 return <span className="anyvia-brand-mark" data-brand-role={role} style={{width:size,height:size}} role={label?'img':undefined} aria-label={label} aria-hidden={label?undefined:true}><img className="brand-color" src={variants[0]} alt=""/><img className="brand-reverse" src={variants[1]} alt=""/><img className="brand-mono" src={variants[2]} alt=""/></span>;
}
