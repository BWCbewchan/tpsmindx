/** Initial editable bank adapted from the supplied form. Answer key is inferred, not supplied. */
export type OnboardingTheorySeedQuestion = {
  question: string
  options: [string, string, string, string]
  correct: number
}

export const onboardingTheorySeedQuestions: OnboardingTheorySeedQuestion[] = [
  {
    question: 'Yếu tố quyết định chất lượng học tập của học sinh là:',
    options: ['Cách thức tổ chức hoạt động học của giáo viên.', 'Phương pháp dạy học của người giáo viên.', 'Tính tích cực hoạt động của học sinh.', 'Sự phối hợp hoạt động của thầy và trò.'], correct: 2,
  },
  {
    question: 'Để hình thành động cơ học tập đúng đắn cho học sinh, giáo viên cần: 1. Khuyến khích bằng điểm số, phần thưởng. 2. Tạo ra và đặt học sinh vào tình huống có vấn đề. 3. Thường xuyên khen ngợi, động viên. 4. Làm nảy sinh nhu cầu, hứng thú học tập. 5. Gắn kiến thức bài giảng với đời sống thực tiễn. Phương án đúng là:',
    options: ['1;2;3', '1;2;5', '2;3;4', '2;4;5'], correct: 3,
  },
  {
    question: 'Yếu tố đóng vai trò quyết định đối với sự hình thành và phát triển năng lực hiểu biết sâu rộng của người thầy giáo là:',
    options: ['Luôn có nhu cầu mở rộng vốn tri thức và tầm hiểu biết của mình.', 'Có khả năng tự học, tự bồi dưỡng để hoàn thiện tri thức.', 'Nghiên cứu để nắm vững nội dung chương trình, giáo trình.', 'Luôn có ý thức học hỏi, tìm tòi để hoàn thiện tri thức.'], correct: 1,
  },
  {
    question: 'Một giáo viên có thể làm gì để khuyến khích học sinh đặt câu hỏi trong phương pháp học khám phá?',
    options: ['Đưa ra câu hỏi mở để khuyến khích sự tò mò.', 'Không đưa ra gợi ý để học sinh tự tìm câu trả lời.', 'Chỉ cung cấp thông tin cơ bản mà không giải thích.', 'Tập trung vào việc dạy lý thuyết.'], correct: 0,
  },
  {
    question: 'Để hình thành mục đích học tập cho học sinh, giáo viên phải:',
    options: ['Đề ra nhiệm vụ rõ ràng, giúp học sinh ý thức đầy đủ nhiệm vụ được giao.', 'Tổ chức cho học sinh thực hiện các hành động học.', 'Xác định rõ mục tiêu của tiết học, bài học.', 'Sử dụng hợp lí và linh hoạt các phương pháp dạy học.'], correct: 0,
  },
  {
    question: 'Khi xử lý tình huống với phụ huynh, giáo viên nên chuẩn bị như thế nào trước cuộc trao đổi?',
    options: ['Thu thập thông tin và xác định mục tiêu của cuộc trao đổi.', 'Đưa ra hình phạt trước khi gặp phụ huynh.', 'Bỏ qua và không liên lạc với phụ huynh.', 'Chỉ nói về những lỗi của học sinh.'], correct: 0,
  },
]

const remainingQuestions: Array<[string, [string, string, string, string], number]> = [
  ['Dấu hiệu học sinh nắm vững khái niệm kỹ thuật:', ['Hiểu → Nhớ → Vận dụng', 'Nhớ → Hiểu → Vận dụng', 'Phân tích → Hiểu → Vận dụng', 'Phân tích → Nhớ → Vận dụng'], 1],
  ['Bản chất của hoạt động dạy là: 1. Tổ chức quá trình tái tạo tri thức, tạo ra cái mới trong tâm lí người học. 2. Biết chế biến tài liệu phù hợp với đặc điểm nhận thức của người học. 3. Tạo ra tính tích cực của người học. 4. Tổ chức quá trình lĩnh hội tri thức, kĩ năng, kĩ xảo của người học. 5. Giúp người học ý thức nhiệm vụ học tập và cách giải quyết. Phương án đúng là:', ['1;2;3', '2;3;4', '1;3;5', '1;2;5'], 1],
  ['Để tránh những sai lầm đáng tiếc trong công tác giáo dục học sinh, người thầy giáo phải có: 1. tính kiên nhẫn; 2. tính nguyên tắc; 3. tính tự kiềm chế; 4. tinh thần trách nhiệm; 5. tính khiêm tốn. Phương án đúng là:', ['1;3;5', '1;2;4', '1;2;3', '1;3;4'], 3],
  ['Tại sao nghệ thuật (Arts) lại được thêm vào mô hình STEM để tạo thành STEAM?', ['Vì nghệ thuật dễ học hơn khoa học', 'Để khuyến khích sự sáng tạo và tư duy thiết kế', 'Vì nghệ thuật giúp tăng điểm thi', 'Vì nghệ thuật không quan trọng trong giáo dục'], 1],
  ['Phương pháp nào giúp giáo viên kiểm tra nhanh sự hiểu bài của học sinh?', ['Đánh giá qua quan sát', 'Thực hiện kiểm tra nhanh', 'Gọi phụ huynh đến trường', 'Sử dụng trò chơi trong lớp học'], 1],
  ['Điều kiện tâm lý bắt buộc để nảy sinh những quan hệ tin cậy của học sinh đối với giáo viên là:', ['Sự vui vẻ, niềm nở với học sinh', 'Sự ân cần, tế nhị với học sinh', 'Sự tôn trọng nhân cách học sinh', 'Sự gần gũi, thân mật với học sinh'], 2],
  ['Trong giáo dục STEAM, Technology thường liên quan đến:', ['Viết mã lập trình', 'Làm bài kiểm tra', 'Đọc sách về công nghệ', 'Viết báo cáo về công nghệ'], 0],
  ['Giáo dục STEAM khuyến khích học sinh làm gì khi gặp vấn đề khó khăn?', ['Bỏ cuộc', 'Tìm cách giải quyết sáng tạo và thử nghiệm nhiều phương pháp khác nhau', 'Đợi giáo viên giúp', 'Chuyển sang làm việc khác'], 1],
  ['Thành phần cơ bản trong nghệ thuật sư phạm của người thầy giáo là:', ['Khả năng ngôn ngữ', 'Khéo léo ứng xử sư phạm', 'Kỹ năng giao tiếp sư phạm', 'Năng lực cảm hóa học sinh'], 1],
  ['Trong STEAM, Science có thể được tích hợp với Arts như thế nào?', ['Vẽ các mô hình hệ mặt trời', 'Viết một bài văn về khoa học', 'Đọc về các nhà khoa học', 'Làm bài kiểm tra khoa học'], 0],
  ['Nhiệm vụ của người thầy giáo trong quá trình dạy học là:', ['Sáng tạo ra tri thức mới cho xã hội và truyền đạt lại', 'Tái tạo tri thức đã có cho bản thân và truyền đạt lại', 'Tổ chức, điều khiển quá trình tái tạo tri thức ở học sinh', 'Sáng tạo tri thức mới cho bản thân và truyền đạt lại'], 2],
  ['Phương pháp giảng dạy tích cực đòi hỏi gì từ giáo viên?', ['Kỹ năng kiểm tra và đánh giá', 'Kỹ năng quản lý lớp học tốt', 'Khả năng nói chuyện lưu loát', 'Khả năng truyền đạt kiến thức nhanh chóng'], 0],
  ['Đặc điểm của kỹ năng: 1. Là tổ hợp nhiều yếu tố hợp thành; 2. Không cần sự tham gia của ý thức; 3. Gắn với một hoạt động cụ thể; 4. Xuất phát từ kiến thức, dựa vào kiến thức; 5. Hình thành trong quá trình hoạt động; 6. Hành động hiệu quả mà tốn ít sức lực. Phương án chọn:', ['1,2,3,4', '1,2,3,5', '1,3,4,5', '1,3,4,6'], 2],
  ['Khi xử lý vấn đề với phụ huynh, giáo viên không nên:', ['Thảo luận giải pháp', 'Trình bày vấn đề', 'Bảo thủ phương pháp dạy', 'Thiết lập cuộc hẹn'], 2],
  ['Một ví dụ đơn giản về hoạt động STEAM cho học sinh cấp 1 là:', ['Lắp ráp một mô hình cầu bằng que kem', 'Viết một bài văn về mùa hè', 'Học thuộc lòng bảng cửu chương', 'Đọc sách về các nhà khoa học'], 0],
  ['Giáo dục STEAM giúp học sinh tiếp cận kiến thức khoa học bằng cách nào?', ['Chỉ học lý thuyết', 'Thực hành thông qua các dự án sáng tạo và thực tế', 'Làm nhiều bài kiểm tra hơn', 'Chỉ ghi nhớ các công thức khoa học'], 1],
  ['Giai đoạn Evaluate trong phương pháp 5E có vai trò gì?', ['Kiểm tra khả năng ghi nhớ của học sinh', 'Đánh giá sự tiến bộ và hiểu biết của học sinh về chủ đề đã học', 'Khuyến khích học sinh học thuộc lòng nội dung', 'Giúp học sinh khám phá thêm thông tin mới'], 1],
  ['Chức năng của người thầy giáo trong hoạt động dạy là:', ['Tổ chức và điều khiển hoạt động học của học sinh', 'Truyền thụ kiến thức cho học sinh', 'Thúc đẩy sự phát triển trí tuệ của học sinh', 'Hình thành nhân cách học sinh'], 0],
  ['Một hạn chế của phương pháp dạy học theo dự án là gì?', ['Khó tổ chức và yêu cầu thời gian', 'Không phát triển được kỹ năng thực hành', 'Học sinh khó hiểu kiến thức', 'Giáo viên khó kiểm tra kết quả'], 0],
  ['Tại sao việc quan sát tổng thể lớp học lại quan trọng trong việc xử lý tình huống?', ['Để biết học sinh có hiểu bài hay không', 'Để đánh giá sự tập trung và phản ứng của học sinh', 'Để xác định học sinh giỏi nhất trong lớp', 'Để xem học sinh làm bài tập về nhà'], 1],
  ['Tình huống do học sinh gây ra thường bao gồm:', ['Mất tập trung, hành vi gây rối, xung đột', 'Sự cố kỹ thuật', 'Lớp học quá ồn ào', 'Giáo viên sử dụng phương pháp không phù hợp'], 0],
  ['Trong giáo dục STEAM, Mathematics giúp học sinh:', ['Chỉ học cách tính toán', 'Áp dụng toán học vào các dự án thực tế', 'Làm bài kiểm tra toán nhanh hơn', 'Ghi nhớ công thức toán học'], 1],
  ['Năng lực hiểu học sinh được coi là:', ['Hạt nhân trong cấu trúc nhân cách của người thầy giáo', 'Yếu tố quyết định sự thành bại trong hoạt động của người thầy giáo', 'Chỉ số cơ bản trong năng lực sư phạm của người thầy giáo', 'Phẩm chất nhân cách đặc trưng của nghề dạy học'], 2],
  ['Biểu hiện của năng lực chế biến tài liệu của người thầy giáo là:', ['Dự đoán thuận lợi và khó khăn khi học sinh tiếp nhận tài liệu', 'Phát hiện khả năng tiềm tàng của học sinh', 'Xây dựng lại tài liệu theo cấu trúc bài giảng khoa học và phù hợp trình độ học sinh', 'Nắm vững các phương pháp dạy học tạo sự sáng tạo'], 2],
  ['Biết lường trước phản ứng của học sinh khi tác động đến các em là biểu hiện của năng lực:', ['Hiểu học sinh', 'Chế biến tài liệu', 'Cảm hóa học sinh', 'Ứng xử sư phạm'], 0],
  ['Làm thế nào giáo viên có thể kết hợp giai đoạn Explore và Elaborate để phát triển kỹ năng giải quyết vấn đề?', ['Tạo bài tập phức tạp để học sinh tự tìm cách giải quyết', 'Cung cấp tài liệu để học sinh học thuộc lòng', 'Yêu cầu học sinh thảo luận nhóm và áp dụng kiến thức vào tình huống thực tế', 'Đưa ra câu hỏi có đáp án rõ ràng'], 2],
  ['Nếu một học sinh liên tục không hoàn thành bài tập về nhà, giáo viên nên làm gì trước tiên?', ['Hỏi học sinh về lý do và lắng nghe câu trả lời', 'Trừng phạt học sinh trước lớp', 'Gọi phụ huynh ngay lập tức', 'Bỏ qua và không quan tâm'], 0],
  ['Trong giai đoạn Elaborate, học sinh được yêu cầu làm gì?', ['Thực hiện các bài kiểm tra để đánh giá tiến trình', 'Áp dụng kiến thức và kỹ năng đã học vào tình huống mới', 'Nghe giảng và ghi chép kiến thức', 'Học thuộc lý thuyết đã học'], 1],
  ['Phản ứng theo tình huống trong lớp học bao gồm:', ['Điều chỉnh tốc độ giảng dạy và sử dụng các hoạt động điều chỉnh', 'Bỏ qua vấn đề', 'Kêu gọi sự giúp đỡ từ bên ngoài', 'Đưa ra hình phạt nghiêm khắc'], 0],
  ['Phương pháp học tập theo dự án có thể được cải tiến như thế nào để phù hợp với học sinh có khả năng học tập khác nhau?', ['Chia học sinh theo nhóm theo khả năng và giao bài tập khác nhau', 'Giao cùng một bài tập cho tất cả học sinh', 'Thực hiện dự án mà không có hướng dẫn', 'Để học sinh tự chọn bài tập dự án'], 0],
  ['STEAM là viết tắt của những lĩnh vực nào?', ['Science, Technology, Engineering, Arts, Mathematics', 'Science, Technology, Education, Arts, Mathematics', 'Social, Technology, Engineering, Arts, Mathematics', 'Science, Teaching, Engineering, Mechanics'], 0],
  ['Một dự án STEAM giúp học sinh học được gì về quá trình thử và sai?', ['Tránh mắc lỗi bằng mọi giá', 'Hiểu rằng sai lầm là một phần của quá trình học tập', 'Chỉ làm việc một cách chính xác', 'Đừng bao giờ thử điều gì mới'], 1],
  ['Để dạy học có vai trò thúc đẩy sự phát triển của học sinh thì:', ['Nội dung và phương pháp phải phù hợp với các yếu tố tương ứng của học sinh', 'Có thể dạy học sinh bất cứ điều gì nếu có phương pháp thích hợp', 'Nội dung và phương pháp phải dựa trên các yếu tố đã phát triển', 'Nội dung và phương pháp phải đi trước sự phát triển, tác động vào vùng phát triển gần nhất'], 3],
  ['Điều gì quan trọng khi xử lý tình huống với đồng nghiệp?', ['Thể hiện sự đồng cảm và tìm giải pháp cùng nhau', 'Trình bày vấn đề một cách trung lập', 'Bỏ qua vấn đề', 'Chỉ trích đồng nghiệp trước mặt người khác'], 0],
  ['Một hoạt động STEAM giúp học sinh hiểu rõ hơn về mối quan hệ giữa nghệ thuật và công nghệ là:', ['Tạo một video hoạt hình ngắn bằng phần mềm máy tính', 'Viết bài văn về nghệ thuật hiện đại', 'Đọc về công nghệ trong nghệ thuật', 'Làm bài kiểm tra về lịch sử nghệ thuật'], 0],
  ['Một hoạt động STEAM có thể giúp học sinh phát triển kỹ năng toán học bằng cách:', ['Chỉ giải quyết các bài toán trắc nghiệm', 'Áp dụng toán học vào các dự án thực tế như đo lường và tính toán', 'Đọc về các nhà toán học', 'Làm bài kiểm tra toán'], 1],
  ['Muốn khơi dậy được những sức mạnh tiềm ẩn bên trong học sinh, người thầy giáo cần phải có:', ['Năng lực hiểu học sinh', 'Lòng yêu nghề, yêu trẻ', 'Lí tưởng đào tạo thế hệ trẻ', 'Tầm hiểu biết sâu rộng'], 1],
  ['Lợi ích chính của việc sử dụng phương pháp học đảo ngược trong lớp học là gì?', ['Tăng cường sự tham gia của học sinh', 'Giảm thời gian học tập', 'Giúp học sinh ghi nhớ kiến thức lâu hơn', 'Giúp học sinh đạt điểm cao'], 0],
  ['Yếu tố tâm lí được coi là hạt nhân trong cấu trúc nhân cách của người thầy giáo là:', ['Thế giới quan', 'Lí tưởng đào tạo thế hệ trẻ', 'Lòng yêu nghề', 'Lòng yêu học sinh'], 1],
  ['Tại sao phương pháp giảng dạy truyền thống lại được xem là hiệu quả trong việc kiểm soát lớp học?', ['Vì học sinh chủ động tham gia bài giảng', 'Vì giáo viên dễ dàng kiểm soát và quản lý học sinh', 'Vì học sinh làm việc nhóm hiệu quả', 'Vì phương pháp này tạo điều kiện thảo luận'], 1],
  ['Làm sao để đánh giá hiệu quả của giai đoạn Engage trong một bài học theo phương pháp 5E?', ['Xem học sinh có trả lời đúng câu hỏi hay không', 'Đo mức độ tham gia và hứng thú của học sinh đối với chủ đề', 'Đánh giá khả năng ghi nhớ kiến thức', 'Kiểm tra kết quả bài thi'], 1],
  ['Trong quá trình học tập, việc tiếp thu tri thức về bản thân hoạt động học (cách học) được tiến hành:', ['Độc lập với việc tiếp thu tri thức, kĩ năng, kĩ xảo', 'Đồng thời với việc tiếp thu tri thức, kĩ năng, kĩ xảo', 'Trước khi tiếp thu tri thức, kĩ năng, kĩ xảo', 'Sau khi tiếp thu tri thức, kĩ năng, kĩ xảo'], 1],
  ['Làm thế nào để kết hợp phương pháp học tập truyền thống và học tập trực tuyến trong một buổi học?', ['Giáo viên dạy lý thuyết ở lớp, học sinh làm bài tập trực tuyến', 'Học sinh học lý thuyết trực tuyến và thảo luận tại lớp', 'Học sinh học cả lý thuyết và bài tập qua Internet', 'Giáo viên dạy tất cả nội dung trực tuyến'], 1],
  ['STEAM giúp học sinh phát triển kỹ năng nào sau đây?', ['Chỉ ghi nhớ kiến thức', 'Tư duy phản biện, sáng tạo và giải quyết vấn đề', 'Đọc và viết nhanh hơn', 'Làm bài thi trắc nghiệm tốt hơn'], 1],
  ['Tại sao giai đoạn Explain trong phương pháp 5E lại quan trọng đối với quá trình học tập của học sinh?', ['Giúp học sinh tự khám phá các khái niệm', 'Tạo điều kiện cho học sinh trình bày và củng cố hiểu biết của mình', 'Để giáo viên kiểm tra và đánh giá học sinh', 'Khuyến khích học sinh thực hiện các bài tập'], 1],
  ['Khi nhận diện tình huống lớp học, giáo viên cần quan sát điều gì?', ['Không khí lớp học và phản ứng của học sinh', 'Kết quả kiểm tra', 'Phản hồi từ phụ huynh', 'Đánh giá của đồng nghiệp'], 0],
  ['Trong xử lý tình huống, tại sao việc đánh giá và điều chỉnh sau tình huống là cần thiết?', ['Để đảm bảo không có tình huống tương tự xảy ra', 'Để giáo viên có thể trừng phạt học sinh nếu cần', 'Để giáo viên có thể thay đổi bài giảng', 'Để tìm ra ai là người gây ra vấn đề'], 0],
  ['Bước đầu tiên trong phương pháp xử lý tình huống lớp học là gì?', ['Đánh giá mức độ nghiêm trọng', 'Xác định vấn đề', 'Lựa chọn giải pháp', 'Thực hiện giải pháp'], 1],
  ['Tại sao phương pháp học tập qua trải nghiệm quan trọng?', ['Giúp học sinh nhớ lý thuyết nhanh chóng', 'Giúp học sinh hiểu sâu về khái niệm qua thực hành thực tế', 'Giúp học sinh chuẩn bị bài tốt hơn', 'Giúp học sinh thi đạt điểm cao'], 1],
  ['Làm thế nào để kết hợp phương pháp học tập truyền thống và học tập trực tuyến trong một buổi học?', ['Giáo viên dạy lý thuyết ở lớp, học sinh làm bài tập trực tuyến', 'Học sinh học lý thuyết trực tuyến và thảo luận tại lớp', 'Học sinh học cả lý thuyết và bài tập qua Internet', 'Giáo viên dạy tất cả nội dung trực tuyến'], 1],
  ['Khi đối mặt với xung đột giữa các học sinh, bước đầu tiên giáo viên nên làm là gì?', ['Lắng nghe cả hai bên và tìm cách giải quyết xung đột một cách hòa bình', 'Trừng phạt học sinh gây ra xung đột', 'Bỏ qua xung đột', 'Gọi phụ huynh đến trường'], 0],
  ['Tri thức và tầm hiểu biết của người thầy giáo được coi là:', ['Năng lực đặc trưng của nghề dạy học', 'Một chỉ số cơ bản của năng lực sư phạm', 'Yếu tố quan trọng trong cấu trúc nhân cách người thầy giáo', 'Năng lực cơ bản, trụ cột của nghề dạy học'], 3],
  ['Một trong những cách phân loại tình huống lớp học là theo:', ['Mức độ ảnh hưởng', 'Độ khó của bài giảng', 'Số lượng học sinh', 'Thời gian trong ngày'], 0],
  ['Hành động có chức năng định hướng và điều chỉnh hoạt động học của học sinh là hành động:', ['Phân tích', 'Mô hình hóa', 'Cụ thể hóa', 'Kiểm tra đánh giá'], 3],
]

onboardingTheorySeedQuestions.push(...remainingQuestions.map(([question, options, correct]) => ({ question, options, correct })))
