import Image from "next/image";

export default function CustomerLogos() {
  const logos = [
    { src: "/images/logos/dpm.png", alt: "Logo DPM Fakultas Teknik UNIMMA" },
    { src: "/images/logos/himanifo.png", alt: "Logo HIMANIFO Teknik Informatika UNIMMA" },
    { src: "/images/logos/hmti.png", alt: "Logo HMTI Teknik Industri UNIMMA" },
    { src: "/images/logos/hmtm.png", alt: "Logo HMTM Teknik Mesin UNIMMA" },
    { src: "/images/logos/hmto.png", alt: "Logo HMTO Teknik Otomotif UNIMMA" },
  ];
  return (
    <section className="keluarga">
      <div className="container">
        <h2 className="keluarga__label">Kami Keluarga Fakultas Teknik UNIMMA</h2>
        <p className="keluarga__sub">
          Dari lintas jurusan dan angkatan, kita tumbuh, berkarya, dan bersinergi
          sebagai satu keluarga besar Fakultas Teknik.
        </p>
        <div className="keluarga__logos">
          {logos.map((l) => (
            <Image
              key={l.src}
              src={l.src}
              alt={l.alt}
              title={l.alt}
              width={1000}
              height={1000}
              sizes="(max-width: 768px) 88px, 118px"
              className="keluarga__logo"
            />
          ))}
        </div>
      </div>
    </section>
  );
}
