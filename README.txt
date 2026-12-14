Quiz grade entry
================

A single page for entering quiz scores into a class list (.xlsx) and
downloading the filled sheet with an added Statistics sheet and charts.
Everything runs in the browser. The class sheet and the grades are never
sent to the web server, and the page loads nothing from other websites.


Files
-----
quiz-grader.html                  the page
quiz-grader.css                   its styles (colors are variables at the top)
quiz-grader.js                    its code
quiz-grader-exceljs.min.js        ExcelJS 4.4.0, reads and writes .xlsx
quiz-grader-jszip.min.js          JSZip 3.10.1, adds the Excel charts
quiz-grader-archivo-latin.woff2   Archivo font
quiz-grader-archivo-latin-ext.woff2   Archivo font (Turkish letters)
LICENSES.txt                      licenses of the bundled libraries and font

All file names start with "quiz-grader", so they won't clash with
anything already on the site.


Putting it on the site
----------------------
1. Copy all of the files above (not the folder) into public_html,
   next to index.html. The page expects them side by side.

   For example, from your own computer:
     scp quiz-grader* <user>@ssh.itu.edu.tr:<path to>/public_html/

2. Make sure the web server can read them:
     chmod 644 quiz-grader*

3. Open  https://web.itu.edu.tr/<user>/quiz-grader.html

4. To link it from the home page, add something like:
     <a href="quiz-grader.html">Quiz grade entry</a>

The "Home" link at the top of the page points to index.html.
Change or remove it in quiz-grader.html if you like.


About saved progress
--------------------
Progress (the loaded sheet and the scores entered so far) is saved in
the browser's local storage so you can close the tab and continue later.
"Load a different sheet" or "forget saved progress" at the bottom of the
page removes it.

Note: local storage belongs to the whole web.itu.edu.tr address, not just
your folder, so pages under other users' folders on the same address,
opened in the same browser, could technically read it. Use "forget saved
progress" after downloading, especially on a shared computer.
