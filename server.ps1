# 12th HSC CBT Exam System - localhost server, NO INSTALL needed.
# Runs on stock Windows PowerShell (built into Windows 10/11) using
# System.Net.HttpListener. No Python, no Node, no internet needed.
# Normally started by double-clicking start.bat.
#   This PC:        http://localhost:8080
#   Other PCs:      http://<this-PC-LAN-IP>:8080   (same Wi-Fi / lab)
# Admin login: admin / admin
param(
    [int]$Port = 8080,
    [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'

$Base = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $Base) { $Base = (Get-Location).Path }
$DbFile = Join-Path $Base 'data.json'
$StaticDir = Join-Path $Base 'static'
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)

# ---------- JSON engine ----------
# IMPORTANT (Windows PowerShell 5.1 bug fix): do NOT use
# System.Web.Script.Serialization.JavaScriptSerializer here. On PS 5.1 the
# objects in this app are wrapped in PSObject (from the pipeline /
# ConvertFrom-Json), and JavaScriptSerializer reflects over the PSObject
# wrapper, hits its parameterized "Item" property and crashes with:
#   "A circular reference was detected while serializing an object of
#    type 'System.Management.Automation.PSParameterizedProperty'."
# ConvertTo-Json / ConvertFrom-Json are built into Windows PowerShell 5.1
# (and PowerShell 7) and understand PSObject wrappers, so use only those.
# Normalize() additionally unwraps every value into plain .NET types
# (Dictionary[string,object] / ArrayList / string / number / bool / $null)
# before serializing, so nothing PSObject-wrapped ever reaches the writer.

function Normalize($v) {
    # Convert any JSON-ish value into Dictionary[string,object] / ArrayList /
    # string / number / bool / $null so the rest of the code is uniform.
    if ($null -eq $v) { return $null }
    # Unwrap PSObject wrappers (pipeline results, Where-Object output, ...)
    # down to the real .NET object underneath. PSCustomObject is handled
    # below via its properties, so do not unwrap that one here.
    if ($v -is [System.Management.Automation.PSObject]) {
        $base = $v.PSObject.BaseObject
        if ($null -ne $base -and -not ($base -is [System.Management.Automation.PSCustomObject])) {
            $unwrapped = Normalize $base
            # Comma-return lists, else PowerShell enumerates them into items.
            if ($unwrapped -is [System.Collections.ArrayList]) { return , $unwrapped }
            return $unwrapped
        }
    }
    if ($v -is [string]) { return [string]$v }
    if ($v -is [bool]) { return [bool]$v }
    # Full .NET type names only: short/float are NOT valid type
    # accelerators in Windows PowerShell 5.1 and crash the server.
    if ($v -is [System.Int32] -or $v -is [System.Int64] -or $v -is [System.Double] -or
        $v -is [System.Decimal] -or $v -is [System.Single] -or $v -is [System.Byte] -or
        $v -is [System.Int16] -or $v -is [System.UInt32] -or $v -is [System.UInt64] -or
        $v -is [System.SByte]) { return $v }
    if ($v -is [System.Collections.IDictionary]) {
        $d = New-Object 'System.Collections.Generic.Dictionary[string,object]'
        foreach ($k in @($v.Keys)) { $d[[string]$k] = Normalize $v[$k] }
        return $d
    }
    if ($v -is [System.Management.Automation.PSCustomObject]) {
        $d = New-Object 'System.Collections.Generic.Dictionary[string,object]'
        foreach ($prop in $v.PSObject.Properties) {
            # Only real data properties; skip parameterized/indexer props.
            if ($prop -is [System.Management.Automation.PSParameterizedProperty]) { continue }
            $d[$prop.Name] = Normalize $prop.Value
        }
        return $d
    }
    if ($v -is [System.Collections.IEnumerable]) {
        $list = New-Object System.Collections.ArrayList
        foreach ($item in $v) { [void]$list.Add((Normalize $item)) }
        return , $list
    }
    # Anything else (should not happen for JSON data): store as text so the
    # serializer can never choke on an unexpected .NET type.
    return [string]$v
}

function ConvertTo-JsonText($obj) {
    $clean = Normalize $obj
    if ($null -eq $clean) { return 'null' }
    # -InputObject (not the pipeline) so single-item / empty lists stay
    # JSON arrays. Depth 30 is far deeper than our data (~7 levels).
    return (ConvertTo-Json -InputObject $clean -Depth 30 -Compress)
}

function ConvertFrom-JsonText([string]$text) {
    if ([string]::IsNullOrWhiteSpace($text)) {
        return (New-Object 'System.Collections.Generic.Dictionary[string,object]')
    }
    # -AsHashtable exists only in PowerShell 7; PS 5.1 returns PSCustomObject.
    # Normalize() turns both into the same Dictionary/ArrayList shape.
    try {
        $parsed = Normalize (ConvertFrom-Json -InputObject $text -AsHashtable -ErrorAction Stop)
    } catch {
        $parsed = Normalize (ConvertFrom-Json -InputObject $text)
    }
    if ($parsed -is [System.Collections.ArrayList]) { return , $parsed }
    return $parsed
}

# ---------- Small helpers ----------
function New-Dict {
    return (New-Object 'System.Collections.Generic.Dictionary[string,object]')
}
function New-List {
    return , (New-Object System.Collections.ArrayList)
}
function Get-Str($dict, [string]$key) {
    if ($dict -is [System.Collections.IDictionary] -and $dict.ContainsKey($key) -and $null -ne $dict[$key]) {
        return [string]$dict[$key]
    }
    return ''
}
function Get-Bool($dict, [string]$key) {
    if ($dict -is [System.Collections.IDictionary] -and $dict.ContainsKey($key) -and $null -ne $dict[$key]) {
        return [bool]$dict[$key]
    }
    return $false
}
function New-Token {
    return ([guid]::NewGuid().ToString('N'))
}
function New-ShortId([string]$prefix) {
    return ($prefix + [guid]::NewGuid().ToString('N').Substring(0, 12))
}
function New-Password {
    $chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
    $pw = ''
    for ($i = 0; $i -lt 6; $i++) { $pw += $chars[(Get-Random -Maximum $chars.Length)] }
    return $pw
}
function Now-Epoch {
    return [long]([DateTimeOffset]::UtcNow.ToUnixTimeSeconds())
}
function Find-ById($list, [string]$id) {
    foreach ($item in $list) {
        if ($item -is [System.Collections.IDictionary] -and [string]$item['id'] -ceq $id) { return $item }
    }
    return $null
}


# No real student data is bundled. Add students from the admin panel.
function Get-FinalStudents {
    return @()
}
function Add-FinalStudents($db) {
    $final = Get-FinalStudents
    $finalIds = @{}
    foreach ($f in $final) { $finalIds[([string]$f['login_id']).ToLower()] = $true }
    $attemptStudentIds = @{}
    foreach ($a in $db['attempts']) { if ($a['student_id']) { $attemptStudentIds[[string]$a['student_id']] = $true } }
    $kept = New-List
    foreach ($x in $db['students']) {
        $xid = [string]$x['id']
        $isOldSeed = ($xid.StartsWith('s_sci_roll') -or $xid.StartsWith('s_com_roll'))
        if ($isOldSeed -and -not $finalIds.ContainsKey(([string]$x['login_id']).ToLower()) -and -not $attemptStudentIds.ContainsKey($xid)) { continue }
        [void]$kept.Add($x)
    }
    $db['students'] = $kept
    foreach ($stu in $final) {
        $existing = $null
        foreach ($x in $db['students']) {
            if ([string]$x['login_id'] -ieq [string]$stu['login_id']) { $existing = $x; break }
        }
        if ($null -eq $existing) {
            foreach ($x in $db['students']) {
                if (([string]$x['name']).Trim() -ieq [string]$stu['name'] -and [string]$x['stream'] -eq [string]$stu['stream'] -and -not (Get-Bool $x 'sample')) { $existing = $x; break }
            }
        }
        if ($existing) {
            $existing['name'] = $stu['name']; $existing['stream'] = $stu['stream']
            $existing['roll_no'] = $stu['roll_no']; $existing['subject_class'] = $stu['subject_class']
            $existing['login_id'] = $stu['login_id']; $existing['seeded_final'] = $true
            if (-not $existing['password']) { $existing['password'] = $stu['password'] }
        } else {
            [void]$db['students'].Add((Normalize $stu))
        }
    }
    if (-not ($db['counters'] -is [System.Collections.IDictionary])) {
        $db['counters'] = Normalize @{ SCI = 1; COM = 1 }
    }
    if ([int]$db['counters']['SCI'] -lt 1) { $db['counters']['SCI'] = 1 }
    if ([int]$db['counters']['COM'] -lt 1) { $db['counters']['COM'] = 1 }
    $db['science_students_added'] = $true
    $db['final_students_added'] = $true
}

# ---------- Seed data (first run only) ----------
function New-SeedDb {
    $seed = @{
        students = @(
            @{ id = 's_demo_sci'; login_id = 'SCI001'; password = 'DEMO123'
               name = 'Demo Student (Science)'; stream = 'Science'
               subject_class = '12th Science - IT'; sample = $true },
            @{ id = 's_demo_com'; login_id = 'COM001'; password = 'DEMO123'
               name = 'Demo Student (Commerce)'; stream = 'Commerce'
               subject_class = '12th Commerce - IT'; sample = $true }
        ) + (Get-FinalStudents)
        papers = @(
            @{ id = 'p_sample_it'; title = 'SAMPLE - IT Prelims 1 (delete after testing)'
               stream = 'Both'; subject = 'Information Technology (IT)'
               duration_min = 30; published = $false; sample = $true
               instructions = 'Sample paper for testing. All questions are compulsory. Each question carries 1 mark. No negative marking.'
               questions = @(
                   @{ section = 'Section A - MCQ'; text = 'Which of the following is an input device?'; options = @('Monitor', 'Keyboard', 'Printer', 'Speaker'); correct = 1; marks = 1 },
                   @{ section = 'Section A - MCQ'; text = 'Full form of CPU is:'; options = @('Central Processing Unit', 'Computer Personal Unit', 'Central Program Utility', 'Control Processing Unit'); correct = 0; marks = 1 },
                   @{ section = 'Section A - MCQ'; text = 'Which memory is volatile?'; options = @('ROM', 'Hard Disk', 'RAM', 'Pen Drive'); correct = 2; marks = 1 },
                   @{ section = 'Section A - MCQ'; text = '1 byte = ?'; options = @('4 bits', '8 bits', '16 bits', '32 bits'); correct = 1; marks = 1 },
                   @{ section = 'Section A - MCQ'; text = 'Which software is used for spreadsheets?'; options = @('MS Word', 'MS Excel', 'MS Paint', 'Notepad'); correct = 1; marks = 1 },
                   @{ section = 'Section B - MCQ'; text = 'HTML is used for:'; options = @('Creating web pages', 'Editing photos', 'Playing games', 'Antivirus'); correct = 0; marks = 1 },
                   @{ section = 'Section B - MCQ'; text = 'Which tag is used for a hyperlink in HTML?'; options = @('<link>', '<a>', '<href>', '<url>'); correct = 1; marks = 1 },
                   @{ section = 'Section B - MCQ'; text = 'WWW stands for:'; options = @('World Wide Web', 'World Web Window', 'Wide World Web', 'Web World Wide'); correct = 0; marks = 1 },
                   @{ section = 'Section B - MCQ'; text = 'Which of these is an operating system?'; options = @('Chrome', 'Windows', 'Google', 'YouTube'); correct = 1; marks = 1 },
                   @{ section = 'Section B - MCQ'; text = 'Shortcut key for Copy is:'; options = @('Ctrl+V', 'Ctrl+X', 'Ctrl+C', 'Ctrl+Z'); correct = 2; marks = 1 }
               ) }
        )
        attempts = @()
        counters = @{ SCI = 1; COM = 1 }
        science_students_added = $true
        final_students_added = $true
        settings = @{ school_name = 'Demo School & Junior College'
                      exam_name = 'Information Technology Preliminary Examination - 1'
                      exam_date = '2026-01-01' }
    }
    return (Normalize $seed)
}

function Save-Db {
    $tmp = $DbFile + '.tmp'
    [System.IO.File]::WriteAllText($tmp, (ConvertTo-JsonText $script:Db), $Utf8NoBom)
    Move-Item -LiteralPath $tmp -Destination $DbFile -Force
}

function Load-Db {
    if (Test-Path -LiteralPath $DbFile) {
        $text = [System.IO.File]::ReadAllText($DbFile, [System.Text.Encoding]::UTF8)
        $db = ConvertFrom-JsonText $text
    } else {
        $db = New-SeedDb
    }
    foreach ($key in @('students', 'papers', 'attempts')) {
        if (-not ($db[$key] -is [System.Collections.ArrayList])) { $db[$key] = New-List }
    }
    if (-not ($db['counters'] -is [System.Collections.IDictionary])) {
        $db['counters'] = Normalize @{ SCI = 1; COM = 1 }
    }
    if (-not ($db['settings'] -is [System.Collections.IDictionary])) {
        $db['settings'] = Normalize @{ school_name = 'Demo School & Junior College'
            exam_name = 'Information Technology Preliminary Examination - 1'; exam_date = '2026-01-01' }
    }
    foreach ($pp in $db['papers']) { if (Get-Bool $pp 'sample') { $pp['published'] = $false } }
    # Board-pattern model papers add/update karo (purane data.json mein bhi)
    $modelFile = Join-Path $Base 'papers_model.json'
    if (Test-Path -LiteralPath $modelFile) {
        try {
            $modelPapers = ConvertFrom-JsonText ([System.IO.File]::ReadAllText($modelFile, [System.Text.Encoding]::UTF8))
            foreach ($mp in $modelPapers) {
                $existing = Find-ById $db['papers'] ([string]$mp['id'])
                if ($null -eq $existing) {
                    [void]$db['papers'].Add($mp)
                } elseif (-not (Get-Bool $db 'model_papers_v2')) {
                    foreach ($k in @('title', 'duration_min', 'instructions', 'subject')) { $existing[$k] = $mp[$k] }
                }
            }
        } catch { }
    }
    if (-not (Get-Bool $db 'final_students_added')) { Add-FinalStudents $db }
    $db['model_papers_added'] = $true
    $db['model_papers_v2'] = $true
    foreach ($att in $db['attempts']) {
        if (($att['manual_marks'] -is [System.Collections.IDictionary]) -and
            -not ($att['teacher_marks'] -is [System.Collections.IDictionary])) {
            $att['teacher_marks'] = $att['manual_marks']
        }
        if ([string]$att['status'] -eq 'submitted') {
            $pp = Find-ById $db['papers'] ([string]$att['paper_id'])
            if ($pp) { Recompute-Attempt $att $pp }
        }
    }
    $script:Db = $db
    Save-Db
}

$script:Sessions = @{}   # token -> Dictionary(role, student_id)

# ---------- Paper helpers ----------
function Q-Marks($q) {
    if ($q.ContainsKey('marks') -and $null -ne $q['marks']) { return [double]$q['marks'] }
    return 1.0
}
function Paper-Total($p) {
    # Effective total: choice groups mein sirf best N questions
    $total = 0.0
    $groups = @{}
    foreach ($q in $p['questions']) {
        $g = Get-Str $q 'choice_group'
        if ($g) {
            if (-not $groups.ContainsKey($g)) { $groups[$g] = New-List }
            [void]$groups[$g].Add($q)
        } else { $total += Q-Marks $q }
    }
    foreach ($g in @($groups.Keys)) {
        $qs = $groups[$g]
        $limit = $qs.Count
        if ($qs[0].ContainsKey('choice_limit') -and $null -ne $qs[0]['choice_limit']) { $limit = [int]$qs[0]['choice_limit'] }
        $sorted = @($qs | ForEach-Object { Q-Marks $_ } | Sort-Object -Descending)
        for ($i = 0; $i -lt [Math]::Min($limit, $sorted.Count); $i++) { $total += $sorted[$i] }
    }
    return $total
}
function Norm-Text($v) {
    $t = ([string]$v).Trim().ToLowerInvariant().Replace('<', '').Replace('>', '')
    $t = [regex]::Replace($t, '[^a-z0-9%$_]+', ' ')
    return ([regex]::Replace($t, '\s+', ' ')).Trim()
}
$script:Stopwords = @{}
foreach ($w in ('the a an and or of to in is are was were be been for with on at by from as it its this that these those any two three four five six state write explain describe define give list mention name what which who whom when where why how do does did can could should would may might must shall will not no yes if then than so such into about between through after before under over per each other more most also very' -split ' ')) { $script:Stopwords[$w] = $true }
function Get-Keywords($text) {
    $out = New-List
    foreach ($w in ((Norm-Text $text) -split ' ')) {
        if ($w.Length -ge 3 -and -not $script:Stopwords.ContainsKey($w) -and -not $out.Contains($w)) {
            [void]$out.Add($w)
        }
    }
    return ,$out
}
function Auto-QuestionMark($q, $a) {
    $t = Get-Str $q 'type'
    if (-not $t) { $t = 'mcq' }
    $marks = Q-Marks $q
    if ($null -eq $a -or (($a -is [string]) -and -not $a.Trim())) { return 0.0 }
    if ($t -eq 'fill') {
        $given = Norm-Text $a
        if ($given) {
            foreach ($acc in ((Get-Str $q 'answer_text') -split '\|')) {
                if ($given -eq (Norm-Text $acc)) { return $marks }
            }
        }
        return 0.0
    }
    if ($t -eq 'multi') {
        $correct = @()
        if ($q['correct'] -is [System.Collections.IList]) { $correct = @($q['correct'] | ForEach-Object { [int]$_ }) }
        $picked = @()
        if ($a -is [System.Collections.IList]) { $picked = @($a | ForEach-Object { [int]$_ }) }
        $hits = @($picked | Where-Object { $correct -contains $_ }).Count
        return [Math]::Min([double]$hits, $marks)
    }
    if ($t -eq 'match') {
        $correct = @()
        if ($q['correct'] -is [System.Collections.IList]) { $correct = @($q['correct'] | ForEach-Object { [int]$_ }) }
        $picked = @()
        if ($a -is [System.Collections.IList]) { $picked = @($a | ForEach-Object { [int]$_ }) }
        if ($correct.Count -eq 0) { return 0.0 }
        $per = $marks / $correct.Count
        $score = 0.0
        for ($j = 0; $j -lt $correct.Count; $j++) {
            if ($j -lt $picked.Count -and $picked[$j] -eq $correct[$j]) { $score += $per }
        }
        return $score
    }
    if ($t -in @('brief', 'program')) {
        $modelKw = Get-Keywords (Get-Str $q 'model_answer')
        if ($modelKw.Count -eq 0) { return 0.0 }
        $given = @{}
        foreach ($w in ((Norm-Text $a) -split ' ')) { if ($w) { $given[$w] = $true } }
        $hits = 0
        foreach ($w in $modelKw) { if ($given.ContainsKey([string]$w)) { $hits++ } }
        $ratio = $hits / $modelKw.Count
        return [Math]::Min($marks, [Math]::Round($ratio * $marks * 2) / 2)
    }
    if ([string]$a -eq [string]$q['correct']) { return $marks }
    return 0.0
}
function Total-WithGroups($p, $marksByQ) {
    $total = 0.0
    $groups = @{}
    $i = 0
    foreach ($q in $p['questions']) {
        $key = [string]$i; $i++
        $m = 0.0
        if ($marksByQ -is [System.Collections.IDictionary] -and $marksByQ.ContainsKey($key) -and $null -ne $marksByQ[$key]) {
            $m = [double]$marksByQ[$key]
        }
        $g = Get-Str $q 'choice_group'
        if ($g) {
            if (-not $groups.ContainsKey($g)) { $groups[$g] = New-List }
            $entry = New-Dict; $entry['m'] = $m
            $entry['limit'] = if ($q.ContainsKey('choice_limit') -and $null -ne $q['choice_limit']) { [int]$q['choice_limit'] } else { 99 }
            [void]$groups[$g].Add($entry)
        } else { $total += $m }
    }
    foreach ($g in @($groups.Keys)) {
        $vals = $groups[$g]
        $limit = [int]$vals[0]['limit']
        $sorted = @($vals | ForEach-Object { [double]$_['m'] } | Sort-Object -Descending)
        for ($j = 0; $j -lt [Math]::Min($limit, $sorted.Count); $j++) { $total += $sorted[$j] }
    }
    return $total
}
function Recompute-Attempt($att, $p) {
    $answers = $att['answers']
    if (-not ($answers -is [System.Collections.IDictionary])) { $answers = New-Dict; $att['answers'] = $answers }
    $auto = New-Dict
    $i = 0
    foreach ($q in $p['questions']) {
        $key = [string]$i; $i++
        $a = if ($answers.ContainsKey($key)) { $answers[$key] } else { $null }
        $auto[$key] = Auto-QuestionMark $q $a
    }
    $teacherRaw = $att['teacher_marks']
    if (-not ($teacherRaw -is [System.Collections.IDictionary])) { $teacherRaw = $att['manual_marks'] }
    $teacher = New-Dict
    if ($teacherRaw -is [System.Collections.IDictionary]) {
        foreach ($k in @($teacherRaw.Keys)) {
            try {
                $idx = [int]$k
                if ($idx -ge 0 -and $idx -lt $p['questions'].Count) {
                    $teacher[[string]$idx] = [Math]::Max(0.0, [Math]::Min([double]$teacherRaw[$k], (Q-Marks $p['questions'][$idx])))
                }
            } catch { }
        }
    }
    $final = New-Dict
    foreach ($k in @($auto.Keys)) {
        $final[$k] = if ($teacher.ContainsKey($k)) { $teacher[$k] } else { $auto[$k] }
    }
    $att['auto_marks'] = $auto
    $att['teacher_marks'] = $teacher
    $att['manual_marks'] = $teacher
    $att['final_marks'] = $final
    $att['auto_score'] = Total-WithGroups $p $auto
    $objMarks = New-Dict; $manMarks = New-Dict
    $i = 0
    foreach ($q in $p['questions']) {
        $key = [string]$i; $i++
        if ((Get-Str $q 'type') -in @('brief', 'program')) { $manMarks[$key] = $final[$key] }
        else { $objMarks[$key] = $auto[$key] }
    }
    $att['objective_score'] = Total-WithGroups $p $objMarks
    $att['manual_score'] = Total-WithGroups $p $manMarks
    $att['score'] = Total-WithGroups $p $final
    $att['total'] = Paper-Total $p
    $changed = 0
    foreach ($k in @($teacher.Keys)) { if ([double]$teacher[$k] -ne [double]$auto[$k]) { $changed++ } }
    $att['teacher_changed'] = $changed
    $pending = $false
    if (-not (Get-Bool $att 'teacher_reviewed')) {
        $i = 0
        foreach ($q in $p['questions']) {
            $key = [string]$i; $i++
            if ((Get-Str $q 'type') -in @('brief', 'program') -and $answers.ContainsKey($key) -and
                ([string]$answers[$key]).Trim() -and -not $teacher.ContainsKey($key)) { $pending = $true }
        }
    }
    $att['pending_manual'] = $pending
}

function Public-Paper($p, [bool]$withQuestions) {
    $out = New-Dict
    foreach ($k in @('id', 'title', 'stream', 'subject', 'duration_min', 'published', 'instructions', 'sample')) {
        if ($p.ContainsKey($k)) { $out[$k] = $p[$k] } else { $out[$k] = $null }
    }
    $out['total_marks'] = Paper-Total $p
    $out['question_count'] = $p['questions'].Count
    if ($withQuestions) {
        $qs = New-List
        foreach ($q in $p['questions']) {
            $qo = New-Dict
            $qo['section'] = Get-Str $q 'section'
            $qo['text'] = Get-Str $q 'text'
            $qt = Get-Str $q 'type'
            if (-not $qt) { $qt = 'mcq' }
            $qo['type'] = $qt
            if ($q['options'] -is [System.Collections.IList]) { $qo['options'] = $q['options'] } else { $qo['options'] = New-List }
            if ($q['pairs_left'] -is [System.Collections.IList]) { $qo['pairs_left'] = $q['pairs_left'] } else { $qo['pairs_left'] = New-List }
            $qo['choice_group'] = if ($q.ContainsKey('choice_group')) { $q['choice_group'] } else { $null }
            $qo['choice_limit'] = if ($q.ContainsKey('choice_limit')) { $q['choice_limit'] } else { $null }
            if ($q.ContainsKey('marks') -and $null -ne $q['marks']) { $qo['marks'] = $q['marks'] } else { $qo['marks'] = 1 }
            [void]$qs.Add($qo)
        }
        $out['questions'] = $qs
    }
    return $out
}

# ---------- HTTP helpers ----------
function Send-Bytes($ctx, [byte[]]$bytes, [string]$contentType, [int]$code) {
    try {
        $ctx.Response.StatusCode = $code
        $ctx.Response.ContentType = $contentType
        $ctx.Response.Headers['Cache-Control'] = 'no-store'
        $ctx.Response.ContentLength64 = $bytes.Length
        $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
    } catch { }
    try { $ctx.Response.Close() } catch { }
}
function Send-Json($ctx, $obj, [int]$code = 200) {
    $bytes = [System.Text.Encoding]::UTF8.GetBytes((ConvertTo-JsonText $obj))
    Send-Bytes $ctx $bytes 'application/json; charset=utf-8' $code
}
function Send-Error($ctx, [string]$msg, [int]$code) {
    $o = New-Dict; $o['error'] = $msg
    Send-Json $ctx $o $code
}
function Send-File($ctx, [string]$path, [string]$contentType) {
    if (-not (Test-Path -LiteralPath $path)) { Send-Error $ctx 'Not found' 404; return }
    Send-Bytes $ctx ([System.IO.File]::ReadAllBytes($path)) $contentType 200
}
function Get-Session($ctx) {
    $tok = $ctx.Request.Headers['X-Token']
    if ($tok -and $script:Sessions.ContainsKey($tok)) { return $script:Sessions[$tok] }
    return $null
}
function Require-Role($ctx, [string]$role) {
    $s = Get-Session $ctx
    if ($null -eq $s -or [string]$s['role'] -cne $role) {
        Send-Error $ctx 'Login required' 401
        return $null
    }
    return $s
}

# ---------- Admin actions ----------
function Add-OneStudent([string]$name, [string]$stream, [string]$subjectClass, $rollNo = $null) {
    $prefix = 'SCI'
    if ($stream -eq 'Commerce') { $prefix = 'COM' }
    $counters = $script:Db['counters']
    $n = 0
    if ($counters.ContainsKey($prefix) -and $null -ne $counters[$prefix]) { $n = [int]$counters[$prefix] }
    do {
        $n++
        $loginId = '{0}{1:000}' -f $prefix, $n
        $exists = $false
        foreach ($s in $script:Db['students']) {
            if ([string]$s['login_id'] -ceq $loginId) { $exists = $true; break }
        }
    } while ($exists)
    $counters[$prefix] = $n
    if (-not $subjectClass) { $subjectClass = "12th $stream" }
    $stu = New-Dict
    $stu['id'] = New-ShortId 's_'
    $stu['login_id'] = $loginId
    $stu['password'] = New-Password
    $stu['name'] = $name
    $stu['stream'] = $stream
    $stu['subject_class'] = $subjectClass
    $stu['roll_no'] = $rollNo
    [void]$script:Db['students'].Add($stu)
    return $stu
}

function Handle-Admin($ctx, [string]$path, $data) {
    $db = $script:Db
    switch ($path) {
        '/api/admin/add-student' {
            $name = (Get-Str $data 'name').Trim()
            if (-not $name) { Send-Error $ctx 'Student name required' 400; return }
            $stream = Get-Str $data 'stream'
            if ($stream -notin @('Science', 'Commerce')) { $stream = 'Science' }
            $stu = Add-OneStudent $name $stream (Get-Str $data 'subject_class').Trim() $data['roll_no']
            Save-Db
            $o = New-Dict; $o['student'] = $stu; Send-Json $ctx $o; return
        }
        '/api/admin/add-students-bulk' {
            $added = New-List
            foreach ($line in ((Get-Str $data 'text') -split "`r?`n")) {
                $parts = @($line -split '\|' | ForEach-Object { $_.Trim() })
                if ($parts.Count -eq 0 -or -not $parts[0]) { continue }
                $stream = 'Science'
                if ($parts.Count -gt 1 -and $parts[1] -ieq 'Commerce') { $stream = 'Commerce' }
                $cls = ''
                if ($parts.Count -gt 2) { $cls = $parts[2] }
                [void]$added.Add((Add-OneStudent $parts[0] $stream $cls))
            }
            Save-Db
            $o = New-Dict; $o['added'] = $added; Send-Json $ctx $o; return
        }
        '/api/admin/delete-student' {
            $sid = Get-Str $data 'student_id'
            $db['students'] = Normalize @($db['students'] | Where-Object { [string]$_['id'] -cne $sid })
            $db['attempts'] = Normalize @($db['attempts'] | Where-Object { [string]$_['student_id'] -cne $sid })
            Save-Db
            $o = New-Dict; $o['ok'] = $true; Send-Json $ctx $o; return
        }
        '/api/admin/reset-password' {
            $stu = Find-ById $db['students'] (Get-Str $data 'student_id')
            if ($null -eq $stu) { Send-Error $ctx 'Student not found' 404; return }
            $stu['password'] = New-Password
            Save-Db
            $o = New-Dict; $o['student'] = $stu; Send-Json $ctx $o; return
        }
        '/api/admin/save-paper' {
            $p = $data['paper']
            if (-not ($p -is [System.Collections.IDictionary])) { $p = New-Dict }
            $title = (Get-Str $p 'title').Trim()
            if (-not $title) { Send-Error $ctx 'Paper title required' 400; return }
            $questions = New-List
            if ($p['questions'] -is [System.Collections.IList]) {
                foreach ($q in $p['questions']) {
                    if (-not ($q -is [System.Collections.IDictionary])) { continue }
                    $text = (Get-Str $q 'text').Trim()
                    if (-not $text) { continue }
                    $qtype = Get-Str $q 'type'
                    if ($qtype -notin @('mcq', 'truefalse', 'multi', 'fill', 'match', 'brief', 'program')) { $qtype = 'mcq' }
                    $opts = New-List
                    if ($qtype -in @('mcq', 'truefalse', 'multi', 'match') -and $q['options'] -is [System.Collections.IList]) {
                        foreach ($opt in $q['options']) {
                            $t = ([string]$opt).Trim()
                            if ($t) { [void]$opts.Add($t) }
                        }
                        if ($opts.Count -lt 2) { continue }
                    }
                    $correct = 0
                    if ($qtype -in @('multi', 'match')) {
                        $cl = New-List
                        if ($q['correct'] -is [System.Collections.IList]) {
                            foreach ($c in $q['correct']) { [void]$cl.Add([int]$c) }
                        }
                        $correct = $cl
                    } elseif ($qtype -in @('mcq', 'truefalse')) {
                        try { $correct = [int]$q['correct'] } catch { $correct = 0 }
                        if ($correct -lt 0) { $correct = 0 }
                        if ($correct -gt ($opts.Count - 1)) { $correct = $opts.Count - 1 }
                    }
                    $marks = 1.0
                    try { $marks = [double]$q['marks'] } catch { $marks = 1.0 }
                    if ($marks -eq 0) { $marks = 1.0 }
                    $section = (Get-Str $q 'section').Trim()
                    if (-not $section) { $section = 'Section A - MCQ' }
                    $qo = New-Dict
                    $qo['section'] = $section; $qo['text'] = $text; $qo['type'] = $qtype
                    $qo['options'] = $opts; $qo['correct'] = $correct; $qo['marks'] = $marks
                    foreach ($k in @('answer_text', 'model_answer', 'pairs_left', 'choice_group', 'choice_limit')) {
                        if ($q.ContainsKey($k) -and $null -ne $q[$k] -and [string]$q[$k] -ne '') { $qo[$k] = $q[$k] }
                    }
                    [void]$questions.Add($qo)
                }
            }
            $stream = Get-Str $p 'stream'
            if ($stream -notin @('Science', 'Commerce', 'Both')) { $stream = 'Both' }
            $duration = 60
            try { $duration = [int]$p['duration_min'] } catch { $duration = 60 }
            if ($duration -le 0) { $duration = 60 }
            $paperId = Get-Str $p 'id'
            if (-not $paperId) { $paperId = New-ShortId 'p_' }
            $paper = New-Dict
            $paper['id'] = $paperId
            $paper['title'] = $title
            $paper['stream'] = $stream
            $paper['subject'] = (Get-Str $p 'subject').Trim()
            $paper['duration_min'] = $duration
            $paper['published'] = Get-Bool $p 'published'
            $paper['instructions'] = (Get-Str $p 'instructions').Trim()
            $paper['questions'] = $questions
            $existing = Find-ById $db['papers'] $paperId
            if ($null -ne $existing) {
                foreach ($k in @($paper.Keys)) { $existing[$k] = $paper[$k] }
                $paper = $existing
            } else {
                [void]$db['papers'].Add($paper)
            }
            Save-Db
            $o = New-Dict; $o['paper'] = Public-Paper $paper $false; Send-Json $ctx $o; return
        }
        '/api/admin/settings' {
            $st = $db['settings']
            foreach ($k in @('school_name', 'exam_name', 'exam_date')) {
                $v = (Get-Str $data $k).Trim()
                if ($v) { $st[$k] = $v }
            }
            Save-Db
            $o = New-Dict; $o['settings'] = $st; Send-Json $ctx $o; return
        }
        { $_ -in @('/api/admin/marks', '/api/admin/manual-marks') } {
            $att = Find-ById $db['attempts'] (Get-Str $data 'attempt_id')
            if ($null -eq $att) { Send-Error $ctx 'Attempt not found' 404; return }
            $p = Find-ById $db['papers'] ([string]$att['paper_id'])
            if ($p) { Recompute-Attempt $att $p }
            $teacher = New-Dict
            if ($att['teacher_marks'] -is [System.Collections.IDictionary]) {
                foreach ($k in @($att['teacher_marks'].Keys)) { $teacher[$k] = $att['teacher_marks'][$k] }
            }
            if (-not ($att['marks_audit'] -is [System.Collections.IList])) { $att['marks_audit'] = New-List }
            if ($data['marks'] -is [System.Collections.IDictionary]) {
                foreach ($k in @($data['marks'].Keys)) {
                    $key = [string]$k
                    $old = if ($teacher.ContainsKey($key)) { $teacher[$key] } else { $att['auto_marks'][$key] }
                    $v = $data['marks'][$k]
                    if ($null -eq $v -or [string]$v -eq '') {
                        if ($teacher.ContainsKey($key)) { $teacher.Remove($key) }
                        $new = $att['auto_marks'][$key]
                    } else {
                        try {
                            $new = [Math]::Max(0.0, [Math]::Min([double]$v, (Q-Marks $p['questions'][[int]$key])))
                        } catch { continue }
                        $teacher[$key] = $new
                    }
                    if ([double]$old -ne [double]$new) {
                        $entry = New-Dict
                        $entry['question'] = [int]$key + 1
                        $entry['auto'] = $att['auto_marks'][$key]
                        $entry['old'] = $old; $entry['new'] = $new; $entry['at'] = Now-Epoch
                        [void]$att['marks_audit'].Add($entry)
                    }
                }
            }
            $att['teacher_marks'] = $teacher
            if (Get-Bool $data 'reviewed') { $att['teacher_reviewed'] = $true }
            if ($p) { Recompute-Attempt $att $p }
            Save-Db
            $o = New-Dict
            $o['score'] = $att['score']; $o['total'] = $att['total']
            $o['auto_score'] = $att['auto_score']
            $o['objective_score'] = $att['objective_score']
            $o['manual_score'] = $att['manual_score']
            $o['teacher_changed'] = $att['teacher_changed']
            $o['pending_manual'] = $att['pending_manual']
            Send-Json $ctx $o; return
        }
        '/api/admin/delete-paper' {
            $pid = Get-Str $data 'paper_id'
            $db['papers'] = Normalize @($db['papers'] | Where-Object { [string]$_['id'] -cne $pid })
            $db['attempts'] = Normalize @($db['attempts'] | Where-Object { [string]$_['paper_id'] -cne $pid })
            Save-Db
            $o = New-Dict; $o['ok'] = $true; Send-Json $ctx $o; return
        }
        '/api/admin/toggle-publish' {
            $p = Find-ById $db['papers'] (Get-Str $data 'paper_id')
            if ($null -eq $p) { Send-Error $ctx 'Paper not found' 404; return }
            $p['published'] = -not (Get-Bool $p 'published')
            Save-Db
            $o = New-Dict; $o['published'] = $p['published']; Send-Json $ctx $o; return
        }
        '/api/admin/reset-attempt' {
            $aid = Get-Str $data 'attempt_id'
            $db['attempts'] = Normalize @($db['attempts'] | Where-Object { [string]$_['id'] -cne $aid })
            Save-Db
            $o = New-Dict; $o['ok'] = $true; Send-Json $ctx $o; return
        }
        '/api/admin/delete-sample' {
            $db['students'] = Normalize @($db['students'] | Where-Object { -not (Get-Bool $_ 'sample') })
            $db['papers'] = Normalize @($db['papers'] | Where-Object { -not (Get-Bool $_ 'sample') })
            $sids = @{}; foreach ($s in $db['students']) { $sids[[string]$s['id']] = $true }
            $pids = @{}; foreach ($p in $db['papers']) { $pids[[string]$p['id']] = $true }
            $db['attempts'] = Normalize @($db['attempts'] | Where-Object {
                $sids.ContainsKey([string]$_['student_id']) -and $pids.ContainsKey([string]$_['paper_id']) })
            Save-Db
            $o = New-Dict; $o['ok'] = $true; Send-Json $ctx $o; return
        }
        default {
            Send-Error $ctx 'Not found' 404; return
        }
    }
}

# ---------- Request routing ----------
function Handle-Request($ctx) {
    $path = $ctx.Request.Url.AbsolutePath
    $method = $ctx.Request.HttpMethod
    $db = $script:Db

    if ($method -eq 'GET') {
        if ($path -eq '/' -or $path -eq '/index.html') {
            Send-File $ctx (Join-Path $StaticDir 'index.html') 'text/html; charset=utf-8'; return
        }
        if ($path.StartsWith('/static/')) {
            $name = [System.IO.Path]::GetFileName($path)
            $ctype = 'application/octet-stream'
            if ($name.EndsWith('.css')) { $ctype = 'text/css; charset=utf-8' }
            elseif ($name.EndsWith('.js')) { $ctype = 'application/javascript; charset=utf-8' }
            elseif ($name.EndsWith('.html')) { $ctype = 'text/html; charset=utf-8' }
            elseif ($name.EndsWith('.jpg') -or $name.EndsWith('.jpeg')) { $ctype = 'image/jpeg' }
            elseif ($name.EndsWith('.png')) { $ctype = 'image/png' }
            Send-File $ctx (Join-Path $StaticDir $name) $ctype; return
        }
        if ($path -eq '/api/settings') {
            $o = New-Dict; $o['settings'] = $db['settings']; Send-Json $ctx $o; return
        }
        if ($path -eq '/api/admin/overview') {
            if ($null -eq (Require-Role $ctx 'admin')) { return }
            $attempts = New-List
            foreach ($a in $db['attempts']) {
                $st = Find-ById $db['students'] ([string]$a['student_id'])
                $pp = Find-ById $db['papers'] ([string]$a['paper_id'])
                $copy = New-Dict
                foreach ($k in @($a.Keys)) { $copy[$k] = $a[$k] }
                $copy['student_name'] = if ($st) { Get-Str $st 'name' } else { '?' }
                $copy['login_id'] = if ($st) { Get-Str $st 'login_id' } else { '?' }
                $copy['roll_no'] = if ($st -and $st.ContainsKey('roll_no')) { $st['roll_no'] } else { $null }
                $copy['stream'] = if ($st) { Get-Str $st 'stream' } else { '?' }
                $copy['paper_title'] = if ($pp) { Get-Str $pp 'title' } else { '?' }
                [void]$attempts.Add($copy)
            }
            $papers = New-List
            foreach ($p in $db['papers']) {
                $pub = Public-Paper $p $false
                $pub['questions'] = $p['questions']
                [void]$papers.Add($pub)
            }
            $o = New-Dict
            $o['settings'] = $db['settings']
            $o['students'] = $db['students']; $o['papers'] = $papers; $o['attempts'] = $attempts
            Send-Json $ctx $o; return
        }
        if ($path -eq '/api/admin/attempt') {
            if ($null -eq (Require-Role $ctx 'admin')) { return }
            $aid = [string]$ctx.Request.QueryString['id']
            $att = Find-ById $db['attempts'] $aid
            if ($null -eq $att) { Send-Error $ctx 'Attempt not found' 404; return }
            $p = Find-ById $db['papers'] ([string]$att['paper_id'])
            if ($p -and [string]$att['status'] -eq 'submitted') { Recompute-Attempt $att $p; Save-Db }
            $stu = Find-ById $db['students'] ([string]$att['student_id'])
            $o = New-Dict
            $o['attempt'] = $att; $o['paper'] = $p
            $o['student_name'] = if ($stu) { Get-Str $stu 'name' } else { '?' }
            $o['login_id'] = if ($stu) { Get-Str $stu 'login_id' } else { '?' }
            $o['roll_no'] = if ($stu -and $stu.ContainsKey('roll_no')) { $stu['roll_no'] } else { $null }
            Send-Json $ctx $o; return
        }
        if ($path -eq '/api/student/papers') {
            $s = Require-Role $ctx 'student'
            if ($null -eq $s) { return }
            $stu = Find-ById $db['students'] ([string]$s['student_id'])
            if ($null -eq $stu) { Send-Error $ctx 'Student not found' 404; return }
            $out = New-List
            foreach ($p in $db['papers']) {
                if ((Get-Bool $p 'published') -and ([string]$p['stream'] -eq 'Both' -or [string]$p['stream'] -eq [string]$stu['stream'])) {
                    $att = $null
                    foreach ($a in $db['attempts']) {
                        if ([string]$a['student_id'] -ceq [string]$stu['id'] -and [string]$a['paper_id'] -ceq [string]$p['id']) { $att = $a; break }
                    }
                    $item = Public-Paper $p $false
                    if ($att) {
                        $item['attempt_status'] = [string]$att['status']
                    } else {
                        $item['attempt_status'] = 'not_started'
                    }
                    [void]$out.Add($item)
                }
            }
            $student = New-Dict
            foreach ($k in @('name', 'login_id', 'stream', 'subject_class', 'roll_no')) { $student[$k] = $stu[$k] }
            $o = New-Dict; $o['settings'] = $db['settings']; $o['student'] = $student; $o['papers'] = $out
            Send-Json $ctx $o; return
        }
        Send-Error $ctx 'Not found' 404; return
    }

    if ($method -eq 'POST') {
        $bodyText = ''
        if ($ctx.Request.HasEntityBody) {
            $reader = New-Object System.IO.StreamReader($ctx.Request.InputStream, [System.Text.Encoding]::UTF8)
            try { $bodyText = $reader.ReadToEnd() } finally { $reader.Close() }
        }
        $data = New-Dict
        if ($bodyText) {
            try {
                $parsed = ConvertFrom-JsonText $bodyText
                if ($parsed -is [System.Collections.IDictionary]) { $data = $parsed }
            } catch { $data = New-Dict }
        }

        if ($path -eq '/api/login') {
            $role = Get-Str $data 'role'
            $user = (Get-Str $data 'username').Trim()
            $pw = Get-Str $data 'password'
            if ($role -eq 'admin') {
                if ($user -ceq 'admin' -and $pw -ceq 'admin') {
                    $tok = New-Token
                    $sess = New-Dict; $sess['role'] = 'admin'
                    $script:Sessions[$tok] = $sess
                    $o = New-Dict; $o['token'] = $tok; $o['role'] = 'admin'
                    Send-Json $ctx $o; return
                }
                Send-Error $ctx 'Wrong admin ID or password' 401; return
            }
            $stu = $null
            foreach ($x in $db['students']) {
                if ([string]$x['login_id'] -ieq $user -and [string]$x['password'] -ceq $pw) { $stu = $x; break }
            }
            if ($null -eq $stu) { Send-Error $ctx 'Wrong Student ID or password' 401; return }
            $tok = New-Token
            $sess = New-Dict; $sess['role'] = 'student'; $sess['student_id'] = [string]$stu['id']
            $script:Sessions[$tok] = $sess
            $o = New-Dict; $o['token'] = $tok; $o['role'] = 'student'; $o['name'] = Get-Str $stu 'name'
            Send-Json $ctx $o; return
        }

        if ($path -eq '/api/logout') {
            $tok = $ctx.Request.Headers['X-Token']
            if ($tok) { $script:Sessions.Remove($tok) }
            $o = New-Dict; $o['ok'] = $true; Send-Json $ctx $o; return
        }

        if ($path.StartsWith('/api/admin/')) {
            if ($null -eq (Require-Role $ctx 'admin')) { return }
            Handle-Admin $ctx $path $data; return
        }

        if ($path -eq '/api/student/start') {
            $s = Require-Role $ctx 'student'
            if ($null -eq $s) { return }
            $stu = Find-ById $db['students'] ([string]$s['student_id'])
            $p = Find-ById $db['papers'] (Get-Str $data 'paper_id')
            if ($null -eq $stu -or $null -eq $p -or -not (Get-Bool $p 'published') -or
                ([string]$p['stream'] -ne 'Both' -and [string]$p['stream'] -ne [string]$stu['stream'])) {
                Send-Error $ctx 'Paper not available' 404; return
            }
            $att = $null
            foreach ($a in $db['attempts']) {
                if ([string]$a['student_id'] -ceq [string]$stu['id'] -and [string]$a['paper_id'] -ceq [string]$p['id']) { $att = $a; break }
            }
            if ($att -and [string]$att['status'] -eq 'submitted') {
                Send-Error $ctx 'You have already submitted this paper. Ask admin to reset if needed.' 400; return
            }
            if ($null -eq $att) {
                $att = New-Dict
                $att['id'] = New-ShortId 'a_'
                $att['student_id'] = [string]$stu['id']
                $att['paper_id'] = [string]$p['id']
                $att['answers'] = New-Dict
                $att['marked'] = New-List
                $att['status'] = 'in_progress'
                $att['started_at'] = Now-Epoch
                $att['submitted_at'] = $null
                $att['score'] = $null
                $att['total'] = Paper-Total $p
                [void]$db['attempts'].Add($att)
                Save-Db
            }
            $elapsed = (Now-Epoch) - [long]$att['started_at']
            $remaining = ([long]$p['duration_min'] * 60) - $elapsed
            if ($remaining -lt 0) { $remaining = 0 }
            $o = New-Dict
            $o['attempt_id'] = [string]$att['id']
            $o['remaining_sec'] = $remaining
            $o['answers'] = $att['answers']
            $o['marked'] = $att['marked']
            $o['paper'] = Public-Paper $p $true
            Send-Json $ctx $o; return
        }

        if ($path -eq '/api/student/save') {
            $s = Require-Role $ctx 'student'
            if ($null -eq $s) { return }
            $att = $null
            foreach ($a in $db['attempts']) {
                if ([string]$a['id'] -ceq (Get-Str $data 'attempt_id') -and [string]$a['student_id'] -ceq [string]$s['student_id']) { $att = $a; break }
            }
            if ($null -eq $att -or [string]$att['status'] -ne 'in_progress') {
                Send-Error $ctx 'Attempt not active' 400; return
            }
            if ($data['answers'] -is [System.Collections.IDictionary]) { $att['answers'] = $data['answers'] }
            else { $att['answers'] = New-Dict }
            if ($data['marked'] -is [System.Collections.IList]) { $att['marked'] = $data['marked'] }
            else { $att['marked'] = New-List }
            Save-Db
            $o = New-Dict; $o['ok'] = $true; Send-Json $ctx $o; return
        }

        if ($path -eq '/api/student/submit') {
            $s = Require-Role $ctx 'student'
            if ($null -eq $s) { return }
            $att = $null
            foreach ($a in $db['attempts']) {
                if ([string]$a['id'] -ceq (Get-Str $data 'attempt_id') -and [string]$a['student_id'] -ceq [string]$s['student_id']) { $att = $a; break }
            }
            if ($null -eq $att) { Send-Error $ctx 'Attempt not found' 404; return }
            $p = Find-ById $db['papers'] ([string]$att['paper_id'])
            if ([string]$att['status'] -eq 'submitted') {
                $o = New-Dict; $o['ok'] = $true; $o['submitted'] = $true
                Send-Json $ctx $o; return
            }
            if ($data['answers'] -is [System.Collections.IDictionary]) { $att['answers'] = $data['answers'] }
            if ($data['marked'] -is [System.Collections.IList]) { $att['marked'] = $data['marked'] }
            $att['status'] = 'submitted'
            $att['submitted_at'] = Now-Epoch
            if ($p) { Recompute-Attempt $att $p }
            Save-Db
            $o = New-Dict; $o['ok'] = $true; $o['submitted'] = $true
            Send-Json $ctx $o; return
        }

        Send-Error $ctx 'Not found' 404; return
    }

    Send-Error $ctx 'Not found' 404
}

# ---------- LAN IP ----------
function Get-LanIps {
    # All usable IPv4 addresses, best first: adapters that have a default
    # gateway (real Wi-Fi / LAN) come before virtual adapters (VMware,
    # Hyper-V, VPN) which students' phones/PCs cannot reach.
    $gatewayIps = @()
    $candidates = @()
    try {
        if (Get-Command Get-NetIPConfiguration -ErrorAction SilentlyContinue) {
            foreach ($cfg in @(Get-NetIPConfiguration -ErrorAction Stop)) {
                $alias = [string]$cfg.InterfaceAlias
                if ($alias -match 'VMware|VirtualBox|Hyper-V|vEthernet|Loopback|Tailscale|ZeroTier') { continue }
                foreach ($addr in @($cfg.IPv4Address)) {
                    $ip = [string]$addr.IPAddress
                    if (-not $ip -or $ip -like '127.*' -or $ip -like '169.254.*') { continue }
                    if ($cfg.IPv4DefaultGateway) { $gatewayIps += $ip } else { $candidates += $ip }
                }
            }
        }
    } catch { }
    if ($gatewayIps.Count -eq 0 -and $candidates.Count -eq 0) {
        try {
            if (Get-Command Get-NetIPAddress -ErrorAction SilentlyContinue) {
                $candidates = @(Get-NetIPAddress -AddressFamily IPv4 -ErrorAction Stop |
                    ForEach-Object { $_.IPAddress } |
                    Where-Object { $_ -and $_ -notlike '127.*' -and $_ -notlike '169.254.*' })
            }
        } catch { $candidates = @() }
    }
    if ($gatewayIps.Count -eq 0 -and $candidates.Count -eq 0) {
        try {
            $candidates = @([System.Net.Dns]::GetHostAddresses([System.Net.Dns]::GetHostName()) |
                Where-Object { $_.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetwork } |
                ForEach-Object { $_.IPAddressToString } |
                Where-Object { $_ -notlike '127.*' -and $_ -notlike '169.254.*' })
        } catch { $candidates = @() }
    }
    $ordered = @()
    foreach ($pool in @($gatewayIps, $candidates)) {
        foreach ($prefix in @('192.168.', '10.', '172.')) {
            foreach ($ip in $pool) {
                if ($ip.StartsWith($prefix) -and $ordered -notcontains $ip) { $ordered += $ip }
            }
        }
        foreach ($ip in $pool) { if ($ordered -notcontains $ip) { $ordered += $ip } }
    }
    if ($ordered.Count -eq 0) { $ordered = @('127.0.0.1') }
    return $ordered
}

# ---------- Start ----------
Load-Db

$listener = $null
$lanOk = $false
try {
    $listener = New-Object System.Net.HttpListener
    $listener.Prefixes.Add("http://+:$Port/")
    $listener.Start()
    $lanOk = $true
} catch {
    try { if ($listener) { $listener.Close() } } catch { }
    try {
        $listener = New-Object System.Net.HttpListener
        $listener.Prefixes.Add("http://localhost:$Port/")
        $listener.Start()
        $lanOk = $false
    } catch {
        Write-Host ''
        Write-Host 'ERROR: Server start nahi ho paya.' -ForegroundColor Red
        Write-Host "Ho sakta hai port $Port pehle se use ho raha hai (purani black window band karo),"
        Write-Host 'ya start.bat par right-click karke "Run as administrator" chalao.'
        Write-Host ("Detail: " + $_.Exception.Message)
        exit 1
    }
}

Write-Host '============================================================'
Write-Host '  Demo School & Junior College - IT Preliminary Examination - 1'
Write-Host '  CBT Exam System chal raha hai (bina Python ke)'
Write-Host "  Is PC par kholo:                 http://localhost:$Port"
if ($lanOk) {
    $lanIps = @(Get-LanIps)
    Write-Host "  Dusre PC / phone (same Wi-Fi):   http://$($lanIps[0]):$Port"
    if ($lanIps.Count -gt 1) {
        Write-Host '  Upar wala na khule to ye bhi try karo:'
        foreach ($extraIp in $lanIps[1..($lanIps.Count - 1)]) {
            Write-Host "                                     http://$extraIp`:$Port"
        }
    }
    Write-Host '  Phone par http likho, https NAHI. Firewall popup aaye to'
    Write-Host '  "Allow access" dabao.'
} else {
    Write-Host '  NOTE: Abhi sirf isi PC par chalega (localhost).'
    Write-Host '  Students dusre PC se connect karein, iske liye start.bat par'
    Write-Host '  right-click karke "Run as administrator" chalao.'
}
Write-Host '  Admin login:  admin / admin'
Write-Host '  Band karne ke liye is window mein Ctrl+C dabao.'
Write-Host '  Exam ke time ye black window BAND MAT KARO.'
Write-Host '============================================================'

if (-not $NoBrowser -and -not $env:CBT_NO_BROWSER) {
    try { Start-Process "http://localhost:$Port" } catch { }
}

try {
    while ($listener.IsListening) {
        $ctx = $null
        try {
            $ctx = $listener.GetContext()
        } catch {
            if (-not $listener.IsListening) { break }
            continue
        }
        try {
            $reqPath = $ctx.Request.Url.AbsolutePath
            if (-not $reqPath.StartsWith('/static/')) {
                Write-Host ("{0} {1} {2}" -f (Get-Date -Format 'HH:mm:ss'), $ctx.Request.HttpMethod, $reqPath)
            }
            Handle-Request $ctx
        } catch {
            Write-Host ("Request error: " + $_.Exception.Message) -ForegroundColor Yellow
            if ($ctx) {
                try { Send-Error $ctx 'Server error' 500 } catch { }
            }
        }
    }
} finally {
    try { $listener.Stop() } catch { }
    try { $listener.Close() } catch { }
}
