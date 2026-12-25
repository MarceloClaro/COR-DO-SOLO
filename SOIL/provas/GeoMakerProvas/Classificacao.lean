import GeoMakerProvas.Basico
import Mathlib.Algebra.Order.Floor.Semiring
import Mathlib.Data.Fintype.Fin

/-!
A classificação do solo e a contraprova da calagem: o corte do conjunto de 90% (`corte_conformal` de
gerar_referencia_solos.py), a junção dos dois métodos (`probabilidades` de motor.js), os grupos de cor do 2º nível, a
folga da CTC da argila e a segunda conta do calcário (criterios.js).
-/

set_option linter.unusedSectionVars false

namespace GeoMaker

open Finset

/-- Se o corte de cada perfil deixa `k` dos outros acima dele, `k` perfis passam no próprio corte. -/
lemma conjunto_cobre {K : Type*} [LinearOrder K] {n k : ℕ} (s c : Fin (n + 1) → K)
    (h : ∀ i, k ≤ #{j | j ≠ i ∧ c i ≤ s j}) : k ≤ #{i | c i ≤ s i} := by
  by_cases hf : ∃ i, s i < c i
  · obtain ⟨i, hi, hm⟩ := (univ.filter fun i => s i < c i).exists_max_image s (by
      obtain ⟨i, hi⟩ := hf
      exact ⟨i, by simpa using hi⟩)
    refine (h i).trans (card_le_card fun j hj => ?_)
    simp only [mem_filter, mem_univ, true_and] at hj hi hm ⊢
    by_contra hc
    exact absurd (hm j (not_le.mp hc)) (not_le.mpr (hi.trans_le hj.2))
  · refine (h 0).trans (card_le_card fun j _ => ?_)
    simpa using not_lt.mp fun hj => hf ⟨j, hj⟩

variable {K : Type*} [Field K] [LinearOrder K] [IsStrictOrderedRing K]

/-- Corte do conjunto: o m-ésimo menor valor entre as chances que a classe certa recebeu nos perfis medidos. -/
def corte (m : ℕ) (l : List K) : K := (l.mergeSort fun a b => decide (a ≤ b)).getD (m - 1) 0

/-- Chance da classe certa em todos os perfis, menos no perfil `i`. -/
def outros {n : ℕ} (s : Fin (n + 1) → K) (i : Fin (n + 1)) : List K :=
  ((List.finRange (n + 1)).filter fun j => decide (j ≠ i)).map s

/-- Do corte para cima ficam pelo menos `n − (m − 1)` dos `n` valores. -/
lemma corte_deixa {l : List K} {m : ℕ} (hm : m - 1 < l.length) :
    l.length - (m - 1) ≤ l.countP fun x => decide (corte m l ≤ x) := by
  have hp : (l.mergeSort fun a b => decide (a ≤ b)).Perm l := List.mergeSort_perm l _
  have hs : (l.mergeSort fun a b => decide (a ≤ b)).Pairwise (fun a b => decide (a ≤ b) = true) :=
    List.pairwise_mergeSort (by simpa using fun a b c => le_trans) (by simpa using le_total) l
  have hl := hp.length_eq
  unfold corte
  rw [← hp.countP_eq]
  generalize l.mergeSort (fun a b => decide (a ≤ b)) = L at hs hl ⊢
  have hm' : m - 1 < L.length := by omega
  have hg : L.getD (m - 1) 0 = L[m - 1] := by simp [List.getD, hm']
  rw [hg]
  calc l.length - (m - 1) = (L.drop (m - 1)).length := by rw [List.length_drop, hl]
    _ = (L.drop (m - 1)).countP fun x => decide (L[m - 1] ≤ x) := by
        symm
        rw [List.countP_eq_length]
        intro x hx
        obtain ⟨k, hk, rfl⟩ := List.mem_iff_getElem.mp hx
        rw [List.length_drop] at hk
        rw [List.getElem_drop]
        rcases Nat.eq_zero_or_pos k with rfl | hk0
        · simp
        · simpa using List.pairwise_iff_getElem.mp hs (m - 1) (m - 1 + k) hm' (by omega) (by omega)
    _ ≤ _ := (List.drop_sublist _ _).countP_le

lemma conta_outros {n : ℕ} (s : Fin (n + 1) → K) (i : Fin (n + 1)) (x : K) :
    (outros s i).countP (fun y => decide (x ≤ y)) = #{j | j ≠ i ∧ x ≤ s j} := by
  unfold outros
  rw [List.countP_map, List.countP_filter, List.countP_eq_length_filter,
    ← List.toFinset_card_of_nodup ((List.nodup_finRange _).filter _)]
  congr 1
  ext j
  simp [and_comm]

lemma tamanho_outros {n : ℕ} (s : Fin (n + 1) → K) (i : Fin (n + 1)) : (outros s i).length = n := by
  have h : ((List.finRange (n + 1)).filter fun j => decide (j ≠ i)).toFinset = univ.erase i := by ext j; simp
  unfold outros
  rw [List.length_map, ← List.toFinset_card_of_nodup ((List.nodup_finRange _).filter _), h, card_erase_of_mem (mem_univ i),
    card_univ, Fintype.card_fin, Nat.add_sub_cancel]

-- `a` é a parte que pode ficar de fora do conjunto: no aplicativo, 0,1
/-- **O conjunto de 90% cumpre o que promete**: em qualquer grupo de perfis, o corte tirado dos outros deixa a classe certa
dentro do conjunto em pelo menos 90% deles, por pior que seja o método que deu as chances. Vale para um solo novo na medida
em que ele se parece com os perfis medidos. -/
theorem conjunto_de_90 [FloorSemiring K] {n : ℕ} (s : Fin (n + 1) → K) {a : K} (h0 : 0 ≤ a) (h1 : a < 1)
    (hm : 1 ≤ ⌊a * (n + 1)⌋₊) :
    (1 - a) * (n + 1) ≤ #{i | corte ⌊a * (n + 1)⌋₊ (outros s i) ≤ s i} := by
  have hn : (0 : K) < n + 1 := by positivity
  have hle : (⌊a * (n + 1)⌋₊ : K) ≤ a * (n + 1) := Nat.floor_le (by positivity)
  have hlt : ⌊a * (n + 1)⌋₊ < n + 1 := by
    have : (⌊a * (n + 1)⌋₊ : K) < ((n + 1 : ℕ) : K) := by push_cast; nlinarith
    exact_mod_cast this
  generalize ⌊a * (n + 1)⌋₊ = m at hm hle hlt ⊢
  have hc : n + 1 - m ≤ #{i | corte m (outros s i) ≤ s i} := by
    refine conjunto_cobre s (fun i => corte m (outros s i)) fun i => ?_
    have := corte_deixa (l := outros s i) (m := m) (by rw [tamanho_outros]; omega)
    rw [conta_outros, tamanho_outros] at this
    omega
  have : ((n + 1 - m : ℕ) : K) ≤ (#{i | corte m (outros s i) ≤ s i} : K) := by exact_mod_cast hc
  rw [Nat.cast_sub hlt.le] at this
  push_cast at this
  linarith

/-- Chance final das classes que o modelo conhece (`probabilidades` de motor.js): a média geométrica `r` das chances dos
dois métodos, `f` (frequências) e `q` (modelo), na escala que devolve a soma das frequências. -/
def juntada {ι : Type*} (s : Finset ι) (f r : ι → K) (i : ι) : K := (∑ j ∈ s, f j) / (∑ j ∈ s, r j) * r i

/-- **Juntar os dois métodos não cria nem perde chance**: as classes que o modelo conhece dividem entre si a mesma soma que
tinham pelas frequências, e as outras ficam com a sua. -/
theorem juncao_guarda_a_soma {ι : Type*} {s : Finset ι} {f r : ι → K} (hr : 0 < ∑ j ∈ s, r j) :
    ∑ i ∈ s, juntada s f r i = ∑ i ∈ s, f i := by
  unfold juntada
  rw [← mul_sum, div_mul_cancel₀ _ hr.ne']

/-- **Quando os dois métodos concordam, a ordem fica**: a classe que está na frente nos dois continua na frente depois de
juntar. -/
theorem juncao_respeita_o_acordo {ι : Type*} {s : Finset ι} {f q r : ι → K} (hf : ∀ i ∈ s, 0 ≤ f i) (hq : ∀ i ∈ s, 0 ≤ q i)
    (hr : ∀ i ∈ s, 0 ≤ r i) (hg : ∀ i ∈ s, r i ^ 2 = f i * q i) {i j : ι} (hi : i ∈ s) (hj : j ∈ s) (h1 : f i ≤ f j)
    (h2 : q i ≤ q j) : juntada s f r i ≤ juntada s f r j := by
  unfold juntada
  refine mul_le_mul_of_nonneg_left ?_ (div_nonneg (sum_nonneg hf) (sum_nonneg hr))
  refine le_of_sq_le_sq ?_ (hr j hj)
  rw [hg i hi, hg j hj]
  exact mul_le_mul h1 h2 (hq i hi) (hf j hj)

/-- Grupo de cor do 2º nível dos Latossolos, Argissolos e Nitossolos, com o matiz na escala do aplicativo (10R = 0;
2,5YR = 2,5; 5YR = 5; 7,5YR = 7,5; 10YR = 10); `none` é a cor neutra ou da página gley. -/
def Vermelho (h : Option K) : Prop := ∃ x, h = some x ∧ x ≤ 5 / 2
def VermelhoAmarelo (h : Option K) : Prop := ∃ x, h = some x ∧ 5 / 2 < x ∧ x < 15 / 2
def Amarelo (h : Option K) : Prop := h = none ∨ ∃ x, h = some x ∧ 15 / 2 ≤ x

/-- **Toda cor cai em um grupo, e só em um**: vermelho (2,5YR ou mais vermelho), amarelo (7,5YR ou mais amarelo) ou o do
meio; nenhuma leitura fica sem grupo nem em dois. -/
theorem cor_em_um_grupo_so (h : Option K) :
    (Vermelho h ∧ ¬VermelhoAmarelo h ∧ ¬Amarelo h) ∨ (¬Vermelho h ∧ VermelhoAmarelo h ∧ ¬Amarelo h) ∨
      (¬Vermelho h ∧ ¬VermelhoAmarelo h ∧ Amarelo h) := by
  unfold Vermelho VermelhoAmarelo Amarelo
  cases h with
  | none => simp
  | some x =>
    simp only [Option.some.injEq, exists_eq_left', reduceCtorEq, false_or, not_and, not_lt, not_le]
    grind

/-- **A resposta sobre a CTC da argila vale para toda a folga**: só sai "atende" ou "não atende" quando o resultado é o
mesmo com a CTC do laboratório até `f` abaixo ou acima; entre os dois, a resposta é "no limite". -/
theorem folga_nao_troca_a_resposta {a x f limite : K} (h1 : a * (1 - f) ≤ x) (h2 : x ≤ a * (1 + f)) :
    (a * (1 + f) < limite → x < limite) ∧ (limite ≤ a * (1 - f) → limite ≤ x) :=
  ⟨fun h => h2.trans_lt h, fun h => h.trans h1⟩

/-- Alumínio trocável, em cmolc/dm³, pela saturação por alumínio (`m`) e pela soma de bases (`s`). -/
def aluminio (m s : K) : K := m * s / (100 - m)

/-- O alumínio calculado devolve a saturação por alumínio que o laboratório informou. -/
theorem aluminio_da_saturacao {m s : K} (hm : m < 100) (hs : 0 < s) : 100 * aluminio m s / (s + aluminio m s) = m := by
  have h : (100 : K) - m ≠ 0 := (sub_pos.mpr hm).ne'
  have e : s + m * s / (100 - m) = 100 * s / (100 - m) := by field_simp; ring
  unfold aluminio
  rw [e]
  field_simp

/-- Segunda conta do calcário (`calagem` de criterios.js), em t/ha: pelo alumínio (`al`) e pelo cálcio com magnésio (`cm`).
Em solo com menos de 15% de argila vale a maior das duas parcelas; nos outros, a soma. -/
def calagemAluminio (areia : Bool) (al cm alvo prnt : K) : K :=
  100 / prnt * if areia then max (2 * al) (alvo - cm) else 2 * al + max 0 (alvo - cm)

/-- **A segunda dose de calcário basta**: aplicada, neutraliza todo o alumínio e leva o cálcio com magnésio ao mínimo de
2 cmolc/dm³ (1 t/ha de calcário com PRNT de 100% repõe 1 cmolc/dm³ na camada de 20 cm). -/
theorem segunda_calagem_basta (areia : Bool) {al cm alvo prnt : K} (ha : 0 ≤ al) (hp : 0 < prnt) :
    al ≤ calagemAluminio areia al cm alvo prnt * prnt / 100 ∧
      alvo ≤ cm + calagemAluminio areia al cm alvo prnt * prnt / 100 := by
  have e (d : K) : 100 / prnt * d * prnt / 100 = d := by field_simp
  unfold calagemAluminio
  rw [e]
  cases areia
  · have h1 := le_max_left 0 (alvo - cm)
    have h2 := le_max_right 0 (alvo - cm)
    simp only [Bool.false_eq_true, ite_false]
    constructor <;> linarith
  · have h1 := le_max_left (2 * al) (alvo - cm)
    have h2 := le_max_right (2 * al) (alvo - cm)
    simp only [ite_true]
    constructor <;> linarith

end GeoMaker
