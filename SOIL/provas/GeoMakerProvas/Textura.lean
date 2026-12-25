import GeoMakerProvas.Basico

namespace GeoMaker

variable {K : Type*} [Field K] [LinearOrder K] [IsStrictOrderedRing K]

/-- As 12 classes texturais do USDA (Soil Survey Manual, 2017). -/
inductive Classe
  | sand | loamySand | sandyLoam | loam | siltLoam | silt
  | sandyClayLoam | clayLoam | siltyClayLoam | sandyClay | siltyClay | clay
  deriving DecidableEq, Repr

/-- `classeTextural` de agua.js; `a`, `s` e `c` são areia, silte e argila em %. -/
def classe (a s c : K) : Classe :=
  if s + 3 / 2 * c < 15 then .sand
  else if s + 2 * c < 30 then .loamySand
  else if 40 ≤ c then (if 45 < a then .sandyClay else if 40 ≤ s then .siltyClay else .clay)
  else if 35 ≤ c ∧ 45 < a then .sandyClay
  else if 27 ≤ c then (if a ≤ 20 then .siltyClayLoam else if a ≤ 45 then .clayLoam else .sandyClayLoam)
  else if 20 ≤ c ∧ s < 28 ∧ 45 < a then .sandyClayLoam
  else if 80 ≤ s ∧ c < 12 then .silt
  else if 50 ≤ s then .siltLoam
  else if 7 ≤ c ∧ 28 ≤ s ∧ a ≤ 52 then .loam
  else .sandyLoam

/-- As regras como estão escritas no manual do USDA, uma por classe. -/
def Regra (a s c : K) : Classe → Prop
  | .sand => s + 3 / 2 * c < 15
  | .loamySand => 15 ≤ s + 3 / 2 * c ∧ s + 2 * c < 30
  | .sandyLoam => (7 ≤ c ∧ c < 20 ∧ 52 < a ∧ 30 ≤ s + 2 * c) ∨ (c < 7 ∧ s < 50 ∧ 30 ≤ s + 2 * c)
  | .loam => 7 ≤ c ∧ c < 27 ∧ 28 ≤ s ∧ s < 50 ∧ a ≤ 52
  | .siltLoam => (50 ≤ s ∧ 12 ≤ c ∧ c < 27) ∨ (50 ≤ s ∧ s < 80 ∧ c < 12)
  | .silt => 80 ≤ s ∧ c < 12
  | .sandyClayLoam => 20 ≤ c ∧ c < 35 ∧ s < 28 ∧ 45 < a
  | .clayLoam => 27 ≤ c ∧ c < 40 ∧ 20 < a ∧ a ≤ 45
  | .siltyClayLoam => 27 ≤ c ∧ c < 40 ∧ a ≤ 20
  | .sandyClay => 35 ≤ c ∧ 45 < a
  | .siltyClay => 40 ≤ c ∧ 40 ≤ s
  | .clay => 40 ≤ c ∧ a ≤ 45 ∧ s < 40

/-- A classe que o aplicativo escolhe cumpre a regra do manual, em qualquer ponto do triângulo. -/
theorem classe_cumpre_a_regra {a s c : K} (h : a + s + c = 100) :
    Regra a s c (classe a s c) := by
  unfold classe
  split_ifs <;> simp only [Regra] <;> grind

/-- As regras do manual não se sobrepõem: nenhum solo cumpre duas ao mesmo tempo. -/
theorem regras_sem_sobreposicao {a s c : K} (hs : 0 ≤ s) (hc : 0 ≤ c) (h : a + s + c = 100)
    {t t' : Classe} (h1 : Regra a s c t) (h2 : Regra a s c t') : t = t' := by
  cases t <;> cases t' <;> simp only [Regra] at h1 h2 <;> first | rfl | (exfalso; grind)

/-- **Toda composição de areia, silte e argila tem uma classe textural, e só uma, e é a que o aplicativo mostra.** -/
theorem classe_textural_correta {a s c : K} (hs : 0 ≤ s) (hc : 0 ≤ c) (h : a + s + c = 100)
    (t : Classe) : classe a s c = t ↔ Regra a s c t :=
  ⟨fun e => e ▸ classe_cumpre_a_regra h, fun r => regras_sem_sobreposicao hs hc h (classe_cumpre_a_regra h) r⟩

/-- Base da equação de água disponível da IN SPA/MAPA 1/2022 (`zarcAD` de agro.js), antes da potência. -/
def baseAD (at' si ar : K) : K :=
  1 + 3591 / 10000 * (-(2128887 / 100000000) * at' - 1005814 / 100000000 * si - 1901894 / 100000000 * ar +
    1171219 / 10000000000 * at' * si + 2073924 / 10000000000 * at' * ar + 6118707 / 100000000000 * si * ar -
    6373789 / 1000000000000 * at' * si * ar)

/-- **A equação da água disponível vale para todo solo**: em qualquer composição que some 100%, a base é
positiva, e a potência da norma sempre existe. -/
theorem agua_disponivel_sempre_existe {at' si ar : K} (ha : 0 ≤ at') (hs : 0 ≤ si) (hr : 0 ≤ ar)
    (h : at' + si + ar = 100) : 0 < baseAD at' si ar := by
  have p1 := mul_nonneg ha hs
  have p2 := mul_nonneg ha hr
  have p3 := mul_nonneg hs hr
  have p4 := mul_nonneg p1 hr
  have q1 : at' * si * ar ≤ 100 * (at' * ar) := by nlinarith [mul_nonneg p2 (sub_nonneg.mpr (by linarith : si ≤ 100))]
  have q2 : at' * si * ar ≤ 100 * (si * ar) := by nlinarith [mul_nonneg p3 (sub_nonneg.mpr (by linarith : at' ≤ 100))]
  have q3 : at' * si * ar ≤ 100 * (at' * si) := by nlinarith [mul_nonneg p1 (sub_nonneg.mpr (by linarith : ar ≤ 100))]
  have am : 9 * (at' * si * ar) ≤ 100 * (at' * si + si * ar + at' * ar) := by
    have e : (100 : K) = at' + si + ar := h.symm
    rw [e]
    nlinarith [mul_nonneg ha (sq_nonneg (si - ar)), mul_nonneg hs (sq_nonneg (at' - ar)),
      mul_nonneg hr (sq_nonneg (at' - si))]
  unfold baseAD
  nlinarith

end GeoMaker
