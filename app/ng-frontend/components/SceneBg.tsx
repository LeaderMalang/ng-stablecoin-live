'use client';

export default function SceneBg(){
  return (
    <div className="bg-orb-3d">
      {/* floating blocks */}
      <div className="float-block f1"><div className="face" /></div>
      <div className="float-block f2"><div className="face" /></div>
      <div className="float-block f3"><div className="face" /></div>

      {/* drifting hex “links” */}
      {Array.from({length:28}).map((_,i)=>(
        <div key={i} className="hex"
          style={{
            left: `${(i*37)%100}%`,
            top: `${60 + (i*11)%40}%`,
            animationDelay: `${-(i%9)}s`,
          }}
        />
      ))}
    </div>
  );
}
