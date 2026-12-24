import GeoMakerProvas.Balanco

namespace GeoMaker

variable {K : Type*} [Field K] [LinearOrder K] [IsStrictOrderedRing K]

/-- Contas acumuladas do manejo (mm): água que falta, irrigação, perda por drenagem, consumo da cultura e chuva. -/
structure Contas (K : Type*) where
  falta : K
  irrigacao : K
  drenagem : K
  consumo : K
  chuva : K

/-- Começo do manejo: solo cheio (capacidade de campo) e contas zeradas. -/
def inicio : Contas K := ⟨0, 0, 0, 0, 0⟩

/-- Um dia de `balancoIrrigado` de agua.js: a chuva entra; se a água que falta chegou à RAW, irriga até
encher; se a chuva passou do que cabia, o excesso drena; depois a cultura consome. -/
def diaManejo (taw kc pTab fator : K) (s : Contas K) (d : K × K) : Contas K :=
  let c := kc * d.2
  let raw := fracaoP pTab fator c * taw
  let d1 := s.falta - d.1
  let r : K × K × K := if raw ≤ d1 then (0, d1, 0) else if d1 < 0 then (0, 0, -d1) else (d1, 0, 0)
  let eta := min c (taw - r.1)
  ⟨r.1 + eta, s.irrigacao + r.2.1, s.drenagem + r.2.2, s.consumo + eta, s.chuva + d.1⟩

/-- O manejo de todos os dias; cada dia é (chuva, ET0). -/
def manejo (taw kc pTab fator : K) (dias : List (K × K)) : Contas K :=
  dias.foldl (diaManejo taw kc pTab fator) inicio

/-- O que se mantém verdadeiro todos os dias. -/
structure ContasCertas (taw : K) (s : Contas K) : Prop where
  massa : s.chuva + s.irrigacao + s.falta = s.consumo + s.drenagem
  falta_min : 0 ≤ s.falta
  falta_max : s.falta ≤ taw
  irrigacao_min : 0 ≤ s.irrigacao
  drenagem_min : 0 ≤ s.drenagem
  drenagem_max : s.drenagem ≤ s.chuva

lemma dia_mantem {taw kc pTab fator : K} (ht : 0 < taw) (hk : 0 ≤ kc) {s : Contas K} {d : K × K}
    (hs : ContasCertas taw s) (hP : 0 ≤ d.1) (he : 0 ≤ d.2) : ContasCertas taw (diaManejo taw kc pTab fator s d) := by
  obtain ⟨m, f0, f1, i0, q0, q1⟩ := hs
  have hc : 0 ≤ kc * d.2 := mul_nonneg hk he
  have hr := raw_positiva ht pTab fator (kc * d.2)
  simp only [diaManejo]
  split_ifs with h1 h2
  · have e0 : 0 ≤ min (kc * d.2) (taw - 0) := le_min hc (by linarith)
    have e1 : min (kc * d.2) (taw - 0) ≤ taw - 0 := min_le_right _ _
    constructor <;> simp only <;> linarith
  · have e0 : 0 ≤ min (kc * d.2) (taw - 0) := le_min hc (by linarith)
    have e1 : min (kc * d.2) (taw - 0) ≤ taw - 0 := min_le_right _ _
    constructor <;> simp only <;> linarith
  · push Not at h2
    have e0 : 0 ≤ min (kc * d.2) (taw - (s.falta - d.1)) := le_min hc (by linarith)
    have e1 : min (kc * d.2) (taw - (s.falta - d.1)) ≤ taw - (s.falta - d.1) := min_le_right _ _
    constructor <;> simp only <;> linarith

lemma manejo_certo {taw kc pTab fator : K} (ht : 0 < taw) (hk : 0 ≤ kc) :
    ∀ {dias : List (K × K)} {s : Contas K}, ContasCertas taw s → (∀ d ∈ dias, 0 ≤ d.1 ∧ 0 ≤ d.2) →
      ContasCertas taw (dias.foldl (diaManejo taw kc pTab fator) s)
  | [], _, hs, _ => hs
  | d :: dias, s, hs, h => by
    simp only [List.foldl_cons]
    exact manejo_certo ht hk (dia_mantem ht hk hs (h d (by simp)).1 (h d (by simp)).2)
      (fun d' h' => h d' (by simp [h']))

section
variable {taw kc pTab fator : K} {dias : List (K × K)}

/-- **A conta da água fecha**: chuva + irrigação + água que falta no fim = consumo + drenagem, sem sobra. -/
theorem conta_da_agua_fecha (ht : 0 < taw) (hk : 0 ≤ kc) (h : ∀ d ∈ dias, 0 ≤ d.1 ∧ 0 ≤ d.2) :
    let s := manejo taw kc pTab fator dias
    s.chuva + s.irrigacao + s.falta = s.consumo + s.drenagem :=
  (manejo_certo ht hk ⟨by simp [inicio], le_rfl, ht.le, le_rfl, le_rfl, le_rfl⟩ h).massa

/-- No manejo, a água que falta fica sempre entre zero e a capacidade do solo. -/
theorem falta_no_manejo_entre (ht : 0 < taw) (hk : 0 ≤ kc) (h : ∀ d ∈ dias, 0 ≤ d.1 ∧ 0 ≤ d.2) :
    0 ≤ (manejo taw kc pTab fator dias).falta ∧ (manejo taw kc pTab fator dias).falta ≤ taw :=
  have s := manejo_certo (pTab := pTab) (fator := fator) ht hk ⟨by simp [inicio], le_rfl, ht.le, le_rfl, le_rfl, le_rfl⟩ h
  ⟨s.falta_min, s.falta_max⟩

/-- **Sem desperdício na conta**: a irrigação somada nunca passa do que a cultura consumiu. -/
theorem irrigacao_ate_o_consumo (ht : 0 < taw) (hk : 0 ≤ kc) (h : ∀ d ∈ dias, 0 ≤ d.1 ∧ 0 ≤ d.2) :
    (manejo taw kc pTab fator dias).irrigacao ≤ (manejo taw kc pTab fator dias).consumo := by
  have s := manejo_certo (pTab := pTab) (fator := fator) ht hk
    (s := inicio) (dias := dias) ⟨by simp [inicio], le_rfl, ht.le, le_rfl, le_rfl, le_rfl⟩ h
  have m : (manejo taw kc pTab fator dias).chuva + (manejo taw kc pTab fator dias).irrigacao +
    (manejo taw kc pTab fator dias).falta = (manejo taw kc pTab fator dias).consumo +
      (manejo taw kc pTab fator dias).drenagem := s.massa
  have a : 0 ≤ (manejo taw kc pTab fator dias).falta := s.falta_min
  have b : (manejo taw kc pTab fator dias).drenagem ≤ (manejo taw kc pTab fator dias).chuva := s.drenagem_max
  linarith

/-- **A drenagem vem só da chuva**: a irrigação calculada nunca empurra água para baixo das raízes. -/
theorem drenagem_so_da_chuva (ht : 0 < taw) (hk : 0 ≤ kc) (h : ∀ d ∈ dias, 0 ≤ d.1 ∧ 0 ≤ d.2) :
    (manejo taw kc pTab fator dias).drenagem ≤ (manejo taw kc pTab fator dias).chuva :=
  (manejo_certo ht hk ⟨by simp [inicio], le_rfl, ht.le, le_rfl, le_rfl, le_rfl⟩ h).drenagem_max

end

/-- Cada irrigação repõe pelo menos a RAW do dia (não há lâminas inúteis) e no máximo o que cabe no solo. -/
theorem lamina_entre_raw_e_taw {taw kc pTab fator : K} (ht : 0 < taw) {s : Contas K} {d : K × K}
    (hf : s.falta ≤ taw) (hP : 0 ≤ d.1)
    (h : (diaManejo taw kc pTab fator s d).irrigacao ≠ s.irrigacao) :
    fracaoP pTab fator (kc * d.2) * taw ≤ (diaManejo taw kc pTab fator s d).irrigacao - s.irrigacao ∧
      (diaManejo taw kc pTab fator s d).irrigacao - s.irrigacao ≤ taw := by
  have := raw_positiva ht pTab fator (kc * d.2)
  simp only [diaManejo] at h ⊢
  split_ifs at h ⊢ with h1 h2
  · simp only [add_sub_cancel_left]
    exact ⟨h1, by linarith⟩
  · simp at h
  · simp at h

end GeoMaker
